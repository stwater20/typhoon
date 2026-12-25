"""抓中央氣象署的預報與警特報，整理成網站用的 forecast.json。

由 .github/workflows/forecast.yml 定時執行，授權碼放在 repo 的 Actions secret：CWA_API_KEY。
    CWA_API_KEY=... python3 scripts/update_forecast.py out/forecast.json

一般預報的風力最高只寫「>= 6」，也沒有陣風和雨量，所以這樣補：
- 沒有颱風警報：只用一般預報的風力。東北季風也會有 9 級強風特報，但那不會放颱風假，不能拿來估。
- 該縣市有颱風警報：再加上強風特報寫的平均風／陣風，和豪雨特報對應的 24 小時雨量下限。
  陸上颱風警報代表 7 級風暴風圈可能進入，風力至少以 7 級計。
"""
import datetime
import json
import os
import pathlib
import re
import sys
import urllib.request

API = 'https://opendata.cwa.gov.tw/api/v1/rest/datastore/'
TW = datetime.timezone(datetime.timedelta(hours=8))
DAYS = 7
CODES = {
    '屏東縣': 'PIF', '高雄市': 'KHH', '台南市': 'TNN', '花蓮縣': 'HUA', '嘉義縣': 'CYQ', '澎湖縣': 'PEN',
    '台東縣': 'TTT', '嘉義市': 'CYI', '宜蘭縣': 'ILA', '雲林縣': 'YUN', '南投縣': 'NAN', '新北市': 'NWT',
    '連江縣': 'LIE', '台北市': 'TPE', '基隆市': 'KEE', '彰化縣': 'CHA', '台中市': 'TXG', '新竹縣': 'HSQ',
    '金門縣': 'KIN', '桃園市': 'TAO', '新竹市': 'HSZ', '苗栗縣': 'MIA',
}
# 豪雨特報分級對應的 24 小時累積雨量下限（毫米）
RAIN = {'大雨': 80, '豪雨': 200, '大豪雨': 350, '超大豪雨': 500}
WIND_TEXT = re.compile(r'([^，。；：\n]*?)(?:局部地區)?有平均風(\d+)級以上或陣風(\d+)級以上')


def fetch(dataset):
    req = urllib.request.Request(API + dataset, headers={'Authorization': os.environ['CWA_API_KEY']})
    with urllib.request.urlopen(req, timeout=60) as res:
        data = json.load(res)
    if data.get('success') != 'true':
        raise SystemExit(f'{dataset} 回傳失敗')
    return data['records']


def norm(name):
    return name.replace('臺', '台')


def parse_time(text):
    t = datetime.datetime.fromisoformat(text)
    return t if t.tzinfo else t.replace(tzinfo=TW)


def day_range(date):
    start = datetime.datetime.combine(date, datetime.time(), TW)
    return start, start + datetime.timedelta(days=1)


def beaufort(text):
    """'5' -> (5, False)、'>= 6' -> (6, True)、'<= 1' -> (1, False)"""
    m = re.search(r'\d+', text)
    return (int(m.group()), '>' in text) if m else None


def daily_wind(records, dates):
    """每個縣市每天的最大預報風力：{代碼: {日期: (級數, 是否為「以上」)}}"""
    out = {}
    for loc in records['Locations'][0]['Location']:
        code = CODES[norm(loc['LocationName'])]
        times = next(e['Time'] for e in loc['WeatherElement'] if e['ElementName'] == '風速')
        for date in dates:
            start, end = day_range(date)
            values = []
            for t in times:
                a = parse_time(t.get('DataTime') or t['StartTime'])
                b = parse_time(t['EndTime']) if 'EndTime' in t else a + datetime.timedelta(hours=3)
                if a < end and b > start:
                    values.append(beaufort(t['ElementValue'][0]['BeaufortScale']))
            values = [v for v in values if v]
            if values:
                out.setdefault(code, {})[date.isoformat()] = max(values)
    return out


def county_in(name, segment):
    """特報文字常寫「基隆北海岸」「恆春半島」；新竹、嘉義有縣也有市，要寫全名才算。"""
    if name in segment:
        return True
    if name[:2] in ('新竹', '嘉義'):
        return False
    return name[:2] in segment or (name == '屏東縣' and '恆春' in segment)


def parse_warnings(by_county, by_text):
    """{代碼: [{kind, start, end, wind?, gust?, rain?}]}"""
    out = {}
    for loc in by_county.get('location', []):
        code = CODES.get(norm(loc['locationName']))
        for h in loc['hazardConditions']['hazards'] if code else []:
            kind = h['info']['phenomena']
            w = {'kind': kind, 'start': h['validTime']['startTime'], 'end': h['validTime']['endTime']}
            if kind in RAIN:
                w['rain'] = RAIN[kind]
            if '強風' in kind:
                w.update(wind=6, gust=8)  # 強風特報最低一級；下面用內文裡更高的級數覆蓋
            out.setdefault(code, []).append(w)
    for rec in by_text.get('record', []):
        if '強風' not in rec['datasetInfo']['datasetDescription']:
            continue
        text = norm(rec['contents']['content']['contentText'])
        for segment, wind, gust in WIND_TEXT.findall(text):
            for name, code in CODES.items():
                if county_in(name, segment):
                    for w in out.get(code, []):
                        if '強風' in w['kind'] and int(wind) > w['wind']:
                            w.update(wind=int(wind), gust=int(gust))
    return out


def build(now, forecast3, forecast7, warnings):
    dates = [now.date() + datetime.timedelta(days=i) for i in range(DAYS)]
    near, far = daily_wind(forecast3, dates[:3]), daily_wind(forecast7, dates)
    counties = {}
    for code in CODES.values():
        days = {}
        for date in dates:
            key = date.isoformat()
            found = near.get(code, {}).get(key) or far.get(code, {}).get(key)
            if not found:
                continue
            wind, at_least = found
            start, end = day_range(date)
            active = [w for w in warnings.get(code, []) if parse_time(w['start']) < end and parse_time(w['end']) > start]
            day = {'wind': wind, 'gust': wind + 2, 'rain': 0}  # 特報的平均風與陣風都差 2 級，沒有陣風預報時比照
            if at_least:
                day['atLeast'] = True
            typhoon = [w['kind'] for w in active if '颱風' in w['kind']]
            if typhoon:
                day['typhoon'] = 'land' if any('陸上' in k for k in typhoon) else 'sea'
                if day['typhoon'] == 'land':
                    day['wind'] = max(day['wind'], 7)
                day['wind'] = max([day['wind']] + [w.get('wind', 0) for w in active])
                day['gust'] = max([day['wind'] + 2] + [w.get('gust', 0) for w in active])
                day['rain'] = max([0] + [w.get('rain', 0) for w in active])
            names = [w['kind'] for w in active if '颱風' not in w['kind']]
            if names:
                day['notes'] = sorted(set(names))
            days[key] = day
        counties[code] = days
    return {'updated': now.isoformat(timespec='minutes'), 'source': '交通部中央氣象署', 'counties': counties}


def main():
    now = datetime.datetime.now(TW)
    data = build(now, fetch('F-D0047-089'), fetch('F-D0047-091'),
                 parse_warnings(fetch('W-C0033-001'), fetch('W-C0033-002')))
    missing = [c for c, d in data['counties'].items() if (now.date() + datetime.timedelta(days=1)).isoformat() not in d]
    if missing:
        raise SystemExit(f'這些縣市沒有明天的預報，不更新：{missing}')
    out = pathlib.Path(sys.argv[1])
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f"{data['updated']}：22 縣市，{out.stat().st_size} bytes")


if __name__ == '__main__':
    main()

export const fixtureFiles = {
  "agency.txt": `﻿agency_id,agency_name,agency_url,agency_timezone,agency_lang,agency_phone,agency_fare_url
2,רכבת ישראל,http://www.rail.co.il,Asia/Jerusalem,he,5770,
5,דן,http://www.dan.co.il,Asia/Jerusalem,he,3456,
15,מטרופולין,http://www.metropoline.com,Asia/Jerusalem,he,5900,
`,
  "routes.txt": `﻿route_id,agency_id,route_short_name,route_long_name,route_desc,route_type,route_color
10933,15,347,דפנה/התדהר-רעננה<->ת.מרכזית תל אביב קומה 6/הורדה-תל אביב יפו-1#,10347-1-#,3,
10934,15,347,ת.מרכזית תל אביב קומה 6/רציפים-תל אביב יפו<->דפנה/התדהר-רעננה-2#,10347-2-#,3,
13428,5,1,מסוף משה ארנס/רציפים-פתח תקווה<->ת.רק''ל הקוממיות/דרך בגין-בת ים-1#,81001-1-#,3,
30103,2,,ת"א ההגנה-תל אביב יפו<->כרמיאל-כרמיאל,406,2,
`,
  "stops.txt": `﻿stop_id,stop_code,stop_name,stop_desc,stop_lat,stop_lon,location_type,parent_station,zone_id
13103,21472,קניון עזריאלי/דרך מנחם בגין,רחוב: דרך מנחם בגין עיר: תל אביב יפו רציף:  קומה: ,32.074584,34.790607,0,,21472
13104,23014,קניון עזריאלי/דרך מנחם בגין,רחוב: דרך מנחם בגין 132 עיר: תל אביב יפו רציף:  קומה: ,32.074453,34.791116,0,,23014
942,39907,התדהר/התעשיה,רחוב: התדהר 15 עיר: רעננה רציף:  קומה: ,32.196211,34.88436,0,,39907
37358,17038,תל אביב מרכז,,32.083715,34.798247,0,,
5000,28627,ת.מרכזית תל אביב קומה 6/הורדה,רחוב: תמח''ת קומה 6 עיר: תל אביב יפו רציף:  קומה: ,32.055512,34.780335,0,,28627
5001,30001,שדרות קק"ל/הרצל,רחוב: הרצל עיר: חולון רציף:  קומה: ,32.01,34.77,0,,30001
`,
  "translations.txt": `﻿trans_id,lang,translation
קניון עזריאלי/דרך מנחם בגין,EN,Azrieli Mall/Menahem Begin Road
תל אביב יפו,EN,Tel Aviv Yafo
רעננה,EN,Ra'anana
התדהר/התעשיה,EN,HaTidhar/HaTa'asiya
שדרות קק"ל/הרצל,EN,KKL Blvd/Herzl
ת.מרכזית תל אביב קומה 6/הורדה,EN,Tel Aviv Central Station 6th Floor/Alight
מטרופולין,EN,Metropoline
`,
};

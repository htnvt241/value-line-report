// ===== 治理警訊 =====
// 官方公告（台股：公開資訊觀測站重大訊息；美股：SEC 申報）近 12 個月
// ＋ 財經新聞標題比對（Google News，失敗時 Bing News）近 90 天。
// 不評分，只把命中的事件依「子項目＋30 天內」合併後列出。
// 關鍵字規則都在下面的 RULES 區，日後要調整只改這裡。
import { CONFIG } from './config.js?v=202612031032';

export const GOV = {
  OFFICIAL_DAYS: 365,  // 官方公告往回看幾天
  NEWS_DAYS: 90,       // 新聞往回看幾天
  MERGE_DAYS: 30,      // 同子項目、相隔幾天內視為同一事件
  SHOW: 5,             // 最多顯示幾個事件，其餘收進「展開更多」
  CACHE_HOURS: 6,
};

// 子項目（合併事件的單位）
const SUB = {
  officer: '高層異動',
  restate: '重編財報',
  late: '財報延遲遞交',
  opinion: '會計師意見／繼續經營疑慮',
  icw: '內控缺失',
  auditor: '更換會計師',
  probe: '調查／訴訟',
  listing: '交易／上市狀態',
  distress: '財務危機',
  control: '經營權爭奪',
};

// ================= 規則 =================
// level：2＝重大（‼ 粗體），1＝一般。回傳 null＝不列入。

// --- 台股：觀測站重大訊息「主旨」 ---
const TW_ROLE = /(董事長|總經理|執行長|財務主管|會計主管|稽核主管|財務長|總裁)/g;
function twTitle(t) {
  t = t.replace(/副董事長|副總經理|副執行長|副總裁/g, '副職');  // 副董事長、副總經理不算
  const other = /代.{0,12}子公司|^.{0,6}代\S{1,40}?公告/.test(t);   // 代子公司、代其他公司公告
  if (/(變更|更換).{0,6}會計師|會計師.{0,6}(變更|更換)/.test(t)) return { sub: 'auditor', level: 1, detail: 'auditor' };
  if (/重編/.test(t) && /財務(報告|報表)|財報/.test(t)) return { sub: 'restate', level: 2 };
  // 「更正」財報多半是更正頁次、附註、iXBRL 等小錯，不列入；只有「重編」才算
  if (/(未能?於|無法於|未能如期|無法如期).{0,20}(公告|申報|公布)|延(後|期|遲).{0,12}(公告|申報|公布).{0,10}(財務報告|財報|年報)|(財務報告|財報|年報).{0,10}延(後|期|遲)/.test(t)) return { sub: 'late', level: 2 };
  if (/(?<!無)保留意見|無法表示意見|否定意見|(?<!無)保留結論|無法作成結論|否定結論|繼續經營.{0,10}不確定/.test(t)) return { sub: 'opinion', level: 2 };
  if (/內部控制/.test(t) && /缺失/.test(t)) return { sub: 'icw', level: 1 };
  if (/(全額交割|變更交易方法|停止買賣|終止上市|終止上櫃|下市|下櫃)/.test(t) && !/恢復|解除|回復|公司債|存託憑證|GDR|權證|ETF|特別股/.test(t) && !other) return { sub: 'listing', level: 2 };
  if (/退票|存款不足|聲請重整|裁定重整|重整聲請|破產|債務違約|發生違約|違約事件|(無法|未能)如期(償還|清償|支付)/.test(t)) return { sub: 'distress', level: 2 };
  if (/檢調|檢察署|地檢署|搜索|約談|起訴|羈押|偵查|背信|掏空|內線交易|違反證(券)?交(易)?法|詐欺|侵占/.test(t)) return { sub: 'probe', level: /澄清|說明.{0,4}媒體|配合|協助|員工/.test(t) ? 1 : 2 };
  if (/裁罰|罰鍰|處以罰|處分書|糾正/.test(t) || (/判決/.test(t) && /刑事|有罪|敗訴/.test(t))) return { sub: 'probe', level: 1 };
  if (/經營權/.test(t)) return { sub: 'control', level: 1 };
  if (/異動/.test(t) && TW_ROLE.test(t) && !other && !/新任/.test(t)) { TW_ROLE.lastIndex = 0; return { sub: 'officer', level: 1, detail: 'officer', roles: [...new Set(t.match(TW_ROLE))] }; }
  TW_ROLE.lastIndex = 0;
  return null;
}

// 觀測站公告「說明」：先拿掉表單裡「（請輸入「辭職」、「退休」…）」這類選項說明，避免誤判
const stripHint = (s) => s.replace(/[（(]請(輸入|填)[^）)]*[）)]/g, '');
const field = (s, label) => { const m = s.match(new RegExp(label + '[^:：\\n]*[:：]\\s*([^\\n]*)')); return m ? m[1].trim() : ''; };
const rocToIso = (s) => { const m = String(s).match(/(\d{2,3})\/(\d{1,2})\/(\d{1,2})/); return m ? `${+m[1] + 1911}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : null; };

function twDetail(kind, text, item) {
  const s = stripHint(text);
  if (kind === 'auditor') {
    if (/內部(組織)?調整|內部輪調|輪調|輪替|事務所內部|內部規定|組織調整/.test(s)) return null;  // 例行輪調
    item.level = /意見不一致|終止委任|不再接受委任|辭任|解任|主動請辭|終止簽證/.test(s) ? 2 : 1;
    return item;
  }
  if (kind === 'officer') {
    const how = field(s, '異動情形') || field(s, '變動類型') || '';
    const why = field(s, '異動原因') || field(s, '變動原因') || '';
    // 「異動情形」是表單選項，最可靠；有填就以它為準，沒填才看原因
    const all = how || why;
    if (/退休|任期屆滿|職務調整|新任|逝世|死亡|升任|調任/.test(how)) return null;
    if (/解任|資遣|免職|撤換/.test(all)) item.level = 2;
    else if (/辭職|辭任|請辭/.test(all)) {
      item.level = 1;
      const eff = rocToIso(field(s, '生效日期'));
      const sudden = eff && item.date && (new Date(eff) - new Date(item.date)) / 86400000 <= 1;
      if (sudden && /另有(規劃|生涯)|生涯規劃|個人(因素|規劃|生涯)/.test(why)) item.level = 2;
    } else if (how || why) return null;          // 退休、任期屆滿、職務調整、新任、死亡 → 例行
    else if (!/辭職|解任|資遣/.test(s)) return null;
    item.note = [how && `異動情形：${how}`, why && why !== how && `原因：${why}`].filter(Boolean).join('；');
    return item;
  }
  return item;
}

// --- 美股：8-K 內文 ---
const US_ROLE = [
  [/\b(chief executive officer|CEO|principal executive officer)\b/i, '執行長'],
  [/\b(chief financial officer|CFO|principal financial officer)\b/i, '財務長'],
  [/\b(principal accounting officer|chief accounting officer|controller)\b/i, '會計主管'],
  [/\b(chair(man|woman|person)? of the board|executive chair(man)?|board chair)\b/i, '董事長'],
  [/\bpresident\b/i, '總裁'],
  [/\b(chief operating officer|COO)\b/i, '營運長'],
];
const US_DEP = /\b(resigned|has resigned|will resign|resignation|tendered (his|her|their) resignation|was terminated|been terminated|terminated (his|her|their|the) (employment|service)|removed|removal|stepped down|will step down|step down|stepping down|departure|will depart|depart(ed|s)? from|ceased to serve|will no longer serve|separation from)\b/i;
const US_COND = /\b(if|in the event|upon (a|any|his|her|such) termination|would be entitled|entitled to|severance|eligible|change in control)\b/i;

function itemSection(text, code) {
  const re = new RegExp('Item\\s*' + code.replace('.', '\\.'), 'i');
  const i = text.search(re);
  if (i < 0) return text;
  const rest = text.slice(i + 10);
  const j = rest.search(/Item\s*\d\.\d\d/i);
  return text.slice(i, j < 0 ? i + 12000 : i + 10 + j);
}
const htmlText = (h) => h.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;|&#160;|&#xa0;/gi, ' ').replace(/&amp;/g, '&').replace(/&#8217;|&#x2019;|&rsquo;/gi, "'").replace(/&#8220;|&#8221;|&ldquo;|&rdquo;/gi, '"')
  .replace(/&#\d+;|&[a-z]+;/gi, ' ').replace(/\s+/g, ' ');

function us502(text, item) {
  const sec = itemSection(text, '5.02');
  const roles = new Set();
  let hit = false, hard = false;
  // 分句：不要在 Mr. / Ms. / Dr. / Inc. 這類縮寫後面斷開
  const sens = [];
  for (const part of sec.split(/(?<=[.;])\s+/)) {
    if (sens.length && /\b(Mr|Ms|Mrs|Dr|Inc|Corp|Co|Ltd|No|Jr|Sr|St|U\.S)\.$/.test(sens[sens.length - 1])) sens[sens.length - 1] += ' ' + part;
    else sens.push(part);
  }
  for (const sen of sens) {
    if (!US_DEP.test(sen) || US_COND.test(sen)) continue;
    // 「Following X's resignation, the Board appointed …（CFO）as interim CEO」這種句子是在講接任者，不算
    if (/^(following|in connection with|as a result of|upon|after|in light of|in conjunction with)\b/i.test(sen.trim())) continue;
    const rs = US_ROLE.filter(([re]) => re.test(sen)).map(([, n]) => n);
    if (!rs.length) continue;
    // 純退休（沒有辭職、解任字眼）→ 例行
    if (/retire/i.test(sen) && !/resign|terminat|remov/i.test(sen)) continue;
    hit = true; rs.forEach((r) => roles.add(r));
    if (/terminat|removed|removal|for cause|effective immediately/i.test(sen)) hard = true;
  }
  if (!hit) return null;   // 只是新人上任或薪酬安排
  item.level = hard ? 2 : 1; item.roles = [...roles];
  item.title = `8-K Item 5.02：${item.roles.join('、')}去職`;
  return item;
}
function us401(text, item) {
  const s = itemSection(text, '4.01');
  const resign = /\bresign\w*|declined? to stand|will not stand for re-?election/i.test(s);
  const disagree = /disagreement/i.test(s) && !/(were|was|have been|had been)\s+no\s+(\w+\s+){0,3}disagreements?/i.test(s);
  const mw = /material weakness/i.test(s);
  if (resign || disagree || mw) {
    item.level = 2;
    item.title = `8-K Item 4.01：${resign ? '會計師辭任' : '更換會計師'}${disagree ? '（有意見不一致）' : ''}${mw ? '（提及重大內控缺失）' : ''}`;
    return item;
  }
  if (/dismiss/i.test(s) && /no\s+(\w+\s+){0,3}disagreements?/i.test(s)) return null;  // 公司主動輪換、無意見不一致 → 例行
  item.level = 1; item.title = '8-K Item 4.01：更換會計師';
  return item;
}

// --- 新聞標題 ---
const LAW_FIRM = /shareholder alert|investor alert|investors? (who|with) (lost|losses|substantial)|class action (lawsuit )?(filed|reminder|deadline)|deadline (reminder|alert)|lead plaintiff|securities (fraud )?(class action|lawsuit)|on behalf of (investors|shareholders)|encourages (investors|shareholders)|announces (an )?investigation|investigating (possible|potential)|reminds (investors|shareholders)|rosen law|pomerantz|levi & korsinsky|bragar|faruqi|glancy|bronstein|schall law|kessler topaz|robbins geller|hagens berman|portnoy|block & leviton|bernstein liebhard|gainey mckenna|johnson fistel|kirby mcinerney|holzer|frank r\. cruz|kahn swick|howard g\. smith|bfa law|gross law|halper sadeh|ademi|monteverde|brodsky|pawar law|bragar eagel|the law offices of/i;

function enNews(t) {
  if (LAW_FIRM.test(t)) return null;
  const former = /\b(former|ex-)\s*(ceo|cfo|chair|president|chief|executive|boss)/i.test(t);
  if (/\b(auditor|ernst|EY|deloitte|pwc|pricewaterhouse\w*|kpmg|bdo|grant thornton)\b/i.test(t) && /\b(resign\w*|quits?|quitting|drops?|dropped|steps? down|exits?|fired|dismiss\w*|withdraw\w*)\b/i.test(t)) return { sub: 'auditor', level: 2 };
  if (/\b(restate\w*|restatement)\b|accounting irregularit|cooking the books|accounting (probe|scandal|fraud|errors?)/i.test(t)) return { sub: 'restate', level: 2 };
  if (/\b(delay\w*|late|postpone\w*|miss\w*|fail\w* to file)\b.{0,40}\b(filing|10-k|10-q|annual report|quarterly report)\b/i.test(t)) return { sub: 'late', level: 2 };
  if (/going concern|adverse opinion|disclaimer of opinion/i.test(t)) return { sub: 'opinion', level: 2 };
  if (/\b(delist\w*|non-?compliance notice|(nasdaq|nyse) (notice|non-?compliance|warning)|trading halt\w*|halts? trading)\b/i.test(t)) return { sub: 'listing', level: 2 };
  if (/\b(chapter 11|bankrupt\w*|insolven\w*|missed (an? )?(interest|debt|bond|loan) payment|debt default|defaults? on)\b/i.test(t)) return { sub: 'distress', level: 2 };
  if (/\b(sec charges|charged by (the )?sec|wells notice|indict\w*|doj (probe|investigation)|justice department (probe|investigation)|subpoena\w*|raid(ed|s)?|fraud charges?|criminal (probe|investigation)|arrested)\b/i.test(t)) return { sub: 'probe', level: 2 };
  if (!former && /\b(ceo|cfo|chief executive|chief financial|chair(man|woman)?|founder|president|coo|boss)\b/i.test(t) && /\b(resign\w*|oust\w*|fired|firing|sack\w*|steps? down|stepping down|stepped down|terminat\w*|removed|removal|exits?|quits?|departure|departs?|leaves|leaving|replaced|replaces)\b/i.test(t)) {
    return { sub: 'officer', level: /oust|fired|firing|sack|terminat|removed|removal|abrupt|sudden|unexpected/i.test(t) ? 2 : 1, roles: enRoles(t) };
  }
  if (/\b(sec (probe|investigation|inquiry)|under investigation|investigat\w*|probe[sd]?|short[- ]sell(er|ing) report|short report|hindenburg|muddy waters|citron research|spruce point|grizzly research)\b/i.test(t)) return { sub: 'probe', level: 1 };
  if (/material weakness/i.test(t)) return { sub: 'icw', level: 1 };
  if (/\b(proxy (fight|battle|contest)|board (dispute|fight|battle)|boardroom (battle|fight|coup)|power struggle)\b/i.test(t)) return { sub: 'control', level: 1 };
  return null;
}
function enRoles(t) {
  const r = [];
  if (/\b(ceo|chief executive|boss)\b/i.test(t)) r.push('執行長');
  if (/\b(cfo|chief financial)\b/i.test(t)) r.push('財務長');
  if (/\bchair(man|woman)?\b/i.test(t)) r.push('董事長');
  if (/\bfounder\b/i.test(t)) r.push('創辦人');
  if (/\bpresident\b/i.test(t)) r.push('總裁');
  if (/\bcoo\b/i.test(t)) r.push('營運長');
  return r;
}

const ZH_ROLE = /(董事長|總經理|執行長|CEO|財務長|會計主管|創辦人|總裁)/g;
function zhNews(t) {
  const former = /前(任)?(董事長|總經理|執行長|財務長|總裁)/.test(t);
  if (/(會計師|事務所|安永|勤業眾信|資誠|安侯建業|德勤|普華永道|畢馬威)/.test(t) && /(請辭|辭任|辭去|終止委任|不再簽證|拒簽|解約)/.test(t)) return { sub: 'auditor', level: 2 };
  if (/重編|作帳|假帳|做帳|虛增|財報不實|財報造假/.test(t)) return { sub: 'restate', level: 2 };
  if (/(財報|財務報告|年報).{0,6}(延遲|延後|延誤|無法如期|未能如期|開天窗)|(延遲|延後|延誤).{0,6}(公布|申報|公告)?(財報|財務報告|年報)/.test(t)) return { sub: 'late', level: 2 };
  if (/(?<!無)保留意見|無法表示意見|否定意見|繼續經營.{0,6}(疑慮|不確定)/.test(t)) return { sub: 'opinion', level: 2 };
  if (/(全額交割|變更交易|停止買賣|終止上市|終止上櫃|下市|下櫃)/.test(t) && !/恢復|解除/.test(t)) return { sub: 'listing', level: 2 };
  if (/聲請重整|申請重整|裁定重整|破產|跳票|退票|債務違約|周轉不靈|週轉不靈/.test(t)) return { sub: 'distress', level: 2 };
  if (/搜索|約談|羈押|起訴|掏空|背信|內線交易|檢調|詐欺|侵占|收押|交保/.test(t) && !/協助調查|證人/.test(t)) return { sub: 'probe', level: 2 };
  if (!former && ZH_ROLE.test(t) && /(請辭|閃辭|辭任|辭職|下台|撤換|解職|解任|遭解|去職|出走|開除|罷免)/.test(t) && !/交棒|接班|退休/.test(t)) {
    ZH_ROLE.lastIndex = 0;
    return { sub: 'officer', level: /閃辭|撤換|解職|解任|遭解|開除|罷免|下台/.test(t) ? 2 : 1, roles: [...new Set(t.match(ZH_ROLE))].map((r) => (r === 'CEO' ? '執行長' : r)) };
  }
  ZH_ROLE.lastIndex = 0;
  if (/裁罰|罰鍰|開罰|(遭|被|啟動|展開|涉).{0,4}調查|調查局/.test(t) && !/協助調查/.test(t)) return { sub: 'probe', level: 1 };
  if (/內控.{0,4}(缺失|疑慮|漏洞)/.test(t)) return { sub: 'icw', level: 1 };
  if (/經營權(之爭|爭奪|大戰)|市場派|董事會內鬨|委託書大戰|內鬥/.test(t)) return { sub: 'control', level: 1 };
  return null;
}

// 新聞搜尋字串（Google 先粗篩，標題再用上面的規則細篩）
function newsQueries(market, name) {
  // Worker 連 Google News 常被擋、改用 Bing；Bing 每次只回約 10 則，所以拆成多個短查詢
  const w = `when:${GOV.NEWS_DAYS}d`;
  const q = (terms) => `"${name}" (${terms.join(' OR ')}) ${w}`;
  if (market === 'TW') return [
    q(['請辭', '閃辭', '辭任', '下台', '撤換', '解職', '去職']),
    q(['會計師', '保留意見', '重編', '作帳', '假帳']),
    q(['搜索', '約談', '羈押', '起訴', '檢調']),
    q(['掏空', '背信', '內線交易', '裁罰', '調查']),
    q(['財報延遲', '延後公布', '全額交割', '下市']),
    q(['跳票', '重整', '違約', '經營權', '市場派']),
  ];
  return [
    q(['CEO resigns', 'CEO ousted', 'CEO steps down', 'CEO fired']),
    q(['CFO resigns', 'chairman resigns', 'founder resigns', 'executive departure']),
    q(['auditor resigns', 'auditor quits', 'restatement', 'accounting irregularities']),
    q(['SEC investigation', 'DOJ probe', 'subpoena', 'indicted', 'fraud']),
    q(['delayed filing', 'late filing', 'Nasdaq notice', 'delisting', 'going concern']),
    q(['short seller', 'material weakness', 'bankruptcy', 'default', 'proxy fight']),
  ];
}

// 公司名稱 → 新聞標題要比對的名字
function nameVariants(stock) {
  if (stock.market === 'TW') return { query: stock.name, test: [stock.name, stock.ticker] };
  let n = stock.name.replace(/\s*\/[A-Z]{2,4}\/?\s*$/i, '');
  for (let k = 0; k < 3; k++) n = n.replace(/[,.]?\s+(inc|incorporated|corp|corporation|co|company|ltd|limited|plc|holdings?|group|n\.?v|s\.?a|l\.?p|the)\.?$/i, '');
  n = n.replace(/[,.]+$/, '').trim();
  const words = n.split(/\s+/);
  const nice = (s) => (s === s.toUpperCase() && s.length > 4 ? s[0] + s.slice(1).toLowerCase() : s); // NVIDIA CORP → Nvidia
  const query = nice(words.slice(0, 2).join(' '));
  const test = new Set([n, words.slice(0, 2).join(' '), words.slice(0, 2).join('')]);
  const generic = /^(american|general|united|first|national|international|global|bank|new|royal|southern|northern|western|eastern|great|central|pacific|atlantic|federal|public|super|smart|digital|advanced|applied|home|energy|health|data|life|world|universal|community|capital|consolidated|standard|union|summit|alpha|first)$/i;
  if (words[0].length >= 4 && !generic.test(words[0])) test.add(words[0]);
  return { query, test: [...test], ticker: stock.ticker.length >= 3 ? stock.ticker : null };
}
function titleHasName(title, v) {
  const low = title.toLowerCase().replace(/[-‐–]/g, ' ');
  for (const n of v.test) {
    if (!n) continue;
    if (/[㐀-鿿]/.test(n)) { if (title.includes(n)) return true; continue; }
    const re = new RegExp('(^|[^a-z0-9])' + n.toLowerCase().replace(/-/g, ' ').replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^a-z0-9]|$)');
    if (re.test(low)) return true;
  }
  if (v.ticker && new RegExp('(^|[^A-Za-z])\\$?' + v.ticker + '([^A-Za-z]|$)').test(title)) return true;
  return false;
}

// ================= 抓資料 =================
const base = () => (CONFIG.WORKER_URL || '').replace(/\/$/, '');
async function wget(path, as = 'json') {
  if (!base()) throw new Error('沒有設定 Worker');
  const r = await fetch(base() + path);
  if (!r.ok) throw new Error(`${r.status} ${path.split('?')[0]}`);
  return as === 'json' ? r.json() : r.text();
}
async function pool(items, n, fn) {
  const out = []; let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]).catch(() => null); } }));
  return out;
}
const iso = (d) => d.toISOString().slice(0, 10);
const daysAgo = (n) => iso(new Date(Date.now() - n * 86400000));

async function officialTW(stock) {
  const since = daysAgo(GOV.OFFICIAL_DAYS);
  const y = new Date().getFullYear() - 1911;
  const lists = await Promise.all([y - 1, y].map((yr) => wget(`/mops/list?id=${stock.ticker}&year=${yr}`).catch((e) => ({ err: e }))));
  if (lists.every((l) => l.err)) throw lists[0].err;
  const rows = lists.flatMap((l) => (l.result && l.result.data) || []);
  const cand = [];
  for (const r of rows) {
    const date = rocToIso(r[2]); if (!date || date < since) continue;
    const title = String(r[4] || '').replace(/[\r\n]+/g, '');
    const c = twTitle(title); if (!c) continue;
    cand.push({ ...c, date, title, official: true, p: r[5] && r[5].parameters, url: 'https://mops.twse.com.tw/mops/#/web/t05st01' });
  }
  // 讀公告內容（主要給高層異動、更換會計師判斷原因；其他類別也附上內容方便閱讀）
  const res = await pool(cand.slice(-30), 4, async (it) => {
    let text = '';
    if (it.p) {
      const d = await wget(`/mops/detail?id=${it.p.companyId}&date=${it.p.enterDate}&sn=${it.p.serialNumber}&kind=${it.p.marketKind}`).catch(() => null);
      const row = d && d.result && d.result.data && d.result.data[0];
      text = row ? String(row[row.length - 1] || '') : '';
    }
    it.text = text.trim();
    if (it.detail) {
      if (!text) return it.detail === 'officer' ? null : it;  // 讀不到內容：高層異動無法判斷原因就略過
      return twDetail(it.detail, text, it);
    }
    return it;
  });
  return res.filter(Boolean);
}

async function officialUS(stock) {
  let cik = stock.cik;
  if (!cik) {
    const t = await wget('/sec/tickers');
    const hit = Object.values(t).find((x) => x.ticker.toUpperCase() === stock.ticker.toUpperCase());
    if (!hit) throw new Error('找不到 CIK');
    cik = String(hit.cik_str).padStart(10, '0');
  }
  const subs = await wget(`/sec/submissions/CIK${cik}`);
  const f = (subs.filings && subs.filings.recent) || {};
  const since = daysAgo(GOV.OFFICIAL_DAYS);
  const cikN = String(+cik);
  const out = [], docs = [], notes = [];
  const forms = f.form || [];
  for (let i = 0; i < forms.length; i++) {
    const date = f.filingDate[i]; if (date < since) continue;
    const form = forms[i], items = (f.items && f.items[i]) || '';
    const acc = f.accessionNumber[i].replace(/-/g, '');
    const url = `https://www.sec.gov/Archives/edgar/data/${cikN}/${acc}/${f.primaryDocument[i]}`;
    const base1 = { date, official: true, url };
    if (/^NT (10-K|10-Q|20-F)/.test(form)) out.push({ ...base1, sub: 'late', level: 2, title: `${form}：${/10-Q/.test(form) ? '季報' : '年報'}延遲遞交通知` });
    if (!/^8-K/.test(form)) continue;
    const it = items.split(',').map((s) => s.trim());
    if (it.includes('4.02')) out.push({ ...base1, sub: 'restate', level: 2, title: '8-K Item 4.02：先前財報不可再採信（需重編）' });
    if (it.includes('3.01')) out.push({ ...base1, sub: 'listing', level: 2, title: '8-K Item 3.01：收到交易所不合規／下市通知' });
    if (it.includes('1.03')) out.push({ ...base1, sub: 'distress', level: 2, title: '8-K Item 1.03：破產或接管' });
    if (it.includes('2.04')) out.push({ ...base1, sub: 'distress', level: 2, title: '8-K Item 2.04：債務加速到期等觸發事件' });
    if (it.includes('4.01')) docs.push({ ...base1, sub: 'auditor', kind: '4.01', path: `/sec/doc/${cikN}/${acc}/${f.primaryDocument[i]}` });
    if (it.includes('5.02')) docs.push({ ...base1, sub: 'officer', kind: '5.02', path: `/sec/doc/${cikN}/${acc}/${f.primaryDocument[i]}` });
  }
  const res = await pool(docs.slice(0, 25), 3, async (d) => {
    const text = htmlText(await wget(d.path, 'text'));
    const item = { sub: d.sub, date: d.date, official: true, url: d.url };
    return d.kind === '4.01' ? us401(text, item) : us502(text, item);
  });
  out.push(...res.filter(Boolean));
  const has8K = forms.some((x) => /^8-K|^10-K|^10-Q/.test(x));
  if (!has8K && forms.some((x) => /^(6-K|20-F)/.test(x))) notes.push('此公司是外國發行人（申報 6-K／20-F，沒有 8-K 項目代號），官方公告只能檢查 NT 20-F，主要靠新聞比對。');
  return { items: out, notes };
}

function parseRSS(xml) {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  return [...doc.querySelectorAll('item')].map((n) => {
    const g = (t) => (n.getElementsByTagName(t)[0] || {}).textContent || '';
    let title = g('title').trim();
    const srcEl = n.getElementsByTagName('source')[0] || n.getElementsByTagNameNS('*', 'Source')[0];  // Google：<source>；Bing：<News:Source>
    const source = srcEl ? srcEl.textContent.trim() : '';
    if (source && title.endsWith(' - ' + source)) title = title.slice(0, -(source.length + 3));  // Google 會在標題後加「 - 來源」
    const d = new Date(g('pubDate'));
    return { title, url: g('link').trim(), source, date: isNaN(d) ? null : iso(d) };
  });
}

async function newsItems(stock) {
  const v = nameVariants(stock);
  const lang = stock.market === 'TW' ? 'zh' : 'en';
  const since = daysAgo(GOV.NEWS_DAYS);
  const res = await Promise.all(newsQueries(stock.market, v.query).map((q) => wget(`/news?lang=${lang}&q=${encodeURIComponent(q)}`, 'text').catch(() => null)));
  if (res.every((x) => x === null)) throw new Error('新聞來源取得失敗');
  const seen = new Set(), out = [];
  for (const xml of res) {
    if (!xml) continue;
    for (const a of parseRSS(xml)) {
      if (!a.date || a.date < since || !titleHasName(a.title, v)) continue;
      const key = a.title.toLowerCase().replace(/[^a-z0-9㐀-鿿]/g, '').slice(0, 50);
      if (seen.has(key)) continue; seen.add(key);
      const c = lang === 'zh' ? zhNews(a.title) : enNews(a.title);
      if (c) out.push({ ...c, ...a, official: false });
    }
  }
  return out;
}

// ================= 合併成事件 =================
function mergeEvents(items) {
  const bySub = {};
  for (const it of items) (bySub[it.sub] = bySub[it.sub] || []).push(it);
  const events = [];
  for (const [sub, arr] of Object.entries(bySub)) {
    arr.sort((a, b) => (a.date < b.date ? -1 : 1));
    let cur = null;
    for (const it of arr) {
      if (cur && (new Date(it.date) - new Date(cur.last)) / 86400000 <= GOV.MERGE_DAYS) { cur.items.push(it); cur.last = it.date; }
      else { cur = { sub, items: [it], first: it.date, last: it.date }; events.push(cur); }
    }
  }
  for (const e of events) {
    e.level = Math.max(...e.items.map((i) => i.level));
    e.official = e.items.filter((i) => i.official);
    e.news = e.items.filter((i) => !i.official);
    e.rep = e.official.find((i) => i.level === e.level) || e.official[0] || e.news.find((i) => i.level === e.level) || e.news[0];
    e.roles = [...new Set(e.items.flatMap((i) => i.roles || []))];
  }
  return events.sort((a, b) => b.level - a.level || (a.last < b.last ? 1 : -1));
}

// ================= 對外 =================
export async function loadGovernance(stock) {
  const key = `gov4:${stock.market}:${stock.ticker}`;
  try { const o = JSON.parse(localStorage.getItem(key)); if (o && Date.now() - o.t < GOV.CACHE_HOURS * 3600000) return o.d; } catch {}
  const errors = [], notes = [];
  const [off, news] = await Promise.all([
    (stock.market === 'TW' ? officialTW(stock).then((items) => ({ items, notes: [] })) : officialUS(stock)).catch((e) => { errors.push('官方公告'); console.warn('governance official', e); return null; }),
    newsItems(stock).catch((e) => { errors.push('新聞'); console.warn('governance news', e); return null; }),
  ]);
  if (off) notes.push(...off.notes);
  const items = [...((off && off.items) || []), ...(news || [])];
  const d = { events: mergeEvents(items), errors, notes, checked: new Date().toISOString() };
  if (errors.length < 2) { try { localStorage.setItem(key, JSON.stringify({ t: Date.now(), d })); } catch {} }
  return d;
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const md = (a, b) => (a === b ? a : a.slice(0, 4) === b.slice(0, 4) ? `${a} ～ ${b.slice(5)}` : `${a} ～ ${b}`);

function eventHTML(e) {
  const r = e.rep;
  const label = SUB[e.sub] + (e.sub === 'officer' && e.roles.length ? `（${e.roles.join('、')}）` : '');
  const tag = r.official ? '〔官方〕' : `〔新聞比對，請自行判斷${r.source ? '｜' + esc(r.source) : ''}〕`;
  const others = e.items.filter((i) => i !== r);
  const otherNews = others.filter((i) => !i.official), otherOff = others.filter((i) => i.official);
  const li = (i) => `<li>${i.date}　<a href="${esc(i.url)}" target="_blank" rel="noopener">${esc(i.title)}</a>${i.official ? '〔官方〕' : i.source ? `<span class="gov-src">｜${esc(i.source)}</span>` : ''}</li>`;
  const more = [
    r.text ? `<details><summary>公告內容</summary><pre class="gov-text">${esc(r.text)}</pre></details>` : '',
    otherOff.length ? `<details><summary>另有 ${otherOff.length} 則相關公告</summary><ul>${otherOff.map(li).join('')}</ul></details>` : '',
    otherNews.length ? `<details><summary>另有 ${otherNews.length} 則相關新聞</summary><ul>${otherNews.map(li).join('')}</ul></details>` : '',
  ].join('');
  return `<li class="lv${e.level}">${e.level === 2 ? '‼ ' : ''}<b>${esc(label)}</b>｜${md(e.first, e.last)}｜<a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.title)}</a> <span class="gov-tag">${tag}</span>${r.note ? `<span class="gov-note">（${esc(r.note)}）</span>` : ''}${more}</li>`;
}

export function governanceHTML(g) {
  const head = `治理警訊（公告 ${Math.round(GOV.OFFICIAL_DAYS / 30)} 個月／新聞 ${GOV.NEWS_DAYS} 天）`;
  if (!g) return `<div class="gov gov-wait">${head}：檢查中…</div>`;
  const notes = [...g.notes];
  if (g.errors.length === 2) return `<div class="gov gov-err">⚠ ${head}：資料取得失敗，無法判斷（不代表沒事）</div>`;
  if (g.errors.length) notes.push(`${g.errors[0]}來源取得失敗，以下只根據${g.errors[0] === '新聞' ? '官方公告' : '新聞'}判斷。`);
  const noteHTML = notes.length ? `<div class="gov-foot">${notes.map(esc).join('<br>')}</div>` : '';
  if (!g.events.length) return `<div class="gov gov-none">${head}：未偵測到治理警訊${noteHTML}</div>`;
  const shown = g.events.slice(0, GOV.SHOW), rest = g.events.slice(GOV.SHOW);
  return `<div class="gov">
    <div class="gov-h">⚠ ${head}</div>
    <ul>${shown.map(eventHTML).join('')}</ul>
    ${rest.length ? `<details class="gov-rest"><summary>展開更多（${rest.length}）</summary><ul>${rest.map(eventHTML).join('')}</ul></details>` : ''}
    <div class="gov-foot">官方＝公司依法申報的公告；新聞為標題關鍵字比對，可能誤判，請點連結自行判斷。不評分。</div>${noteHTML}
  </div>`;
}

// 測試用（網站不會用到）
export const _test = { twTitle, twDetail, us502, us401, enNews, zhNews, nameVariants, titleHasName, mergeEvents };

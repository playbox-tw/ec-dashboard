// 蝦皮｜總表（通路總覽，2026-12-14 第 1 塊）資料層純函式測試：node scripts/shopee-overview.test.cjs
//   從 js/profit.js 抽 SHP-OV-PURE-BEGIN/END，以及它用到的 MOMO_ANALYSIS_CFG、momoMoney、_momoEsc。
//   資料全是合成的假資料；不碰瀏覽器、不碰雲端。
'use strict';
const fs=require('fs'), path=require('path'), assert=require('assert');
const src=fs.readFileSync(path.join(__dirname,'..','js','profit.js'),'utf8').replace(/\r\n/g,'\n');
const between=(a,b)=>{ const i=src.indexOf(a), j=src.indexOf(b,i); if(i<0||j<0) throw new Error('找不到 '+a); if(src.indexOf(a,i+1)>=0) throw new Error('標記重複 '+a); return src.slice(i,j+b.length); };
const line=re=>{ const m=src.match(re); if(!m) throw new Error('找不到 '+re); return m[0]; };
const code=[ line(/^const MOMO_ANALYSIS_CFG=.*$/m), line(/^const _momoEsc=.*$/m), line(/^function momoMoney\(v\)\{.*$/m),
  between('/* ═══ SHP-OV-PURE-BEGIN','/* ═══ SHP-OV-PURE-END ═══ */'),
  'return { SHP_OV_SHOPS, shpOvPrevMonth, shpOvMergeMonth, shpOvTotals, shpOvSumShops, shpOvCmp, shpOvAnalysisCalc, shpOvIndexMonths, shpOvIndexSource, shpOvMonthTag, shpOvHalvesNote, shpOvHalfOnlyTxt, shpOvSrcTag, shpOvQtyMissing, SHP_OV_HALF_TXT, CFG:MOMO_ANALYSIS_CFG };' ].join('\n');
const T=new Function(code)();
let n=0; const ok=(c,m)=>{ assert.ok(c,m); n++; }; const eq=(a,b,m)=>{ assert.deepStrictEqual(a,b,m); n++; };
const near=(a,b,m)=>{ assert.ok(Math.abs(a-b)<1e-9, m+'：'+a+' ≠ '+b); n++; };
// 一列報表：pure 預設＝gross−ads−rev×0.2（跟報表存的一樣是「存好的值」，測試不重算）
const R=(code,qty,rev,gross,ads,o)=>Object.assign({code,name:'品'+code,qty,rev,gross,adsFee:ads,platFee:rev*0.2,pureProfit:gross-ads-rev*0.2,fromMobic:true,stock:5},o||{});
const tot=rows=>T.shpOvTotals(rows);

// ── 測試通路不在四家裡；跟淨利表 SUMMARY_SHOPS 同一份 ──
eq(T.SHP_OV_SHOPS,['好麻吉','玩樂','森之旅','維克'],'四家');
ok(T.SHP_OV_SHOPS.indexOf('測試通路')<0,'不含測試通路');
{ const shops=line(/^const SHOPS=\[.*$/m), tid=line(/^const TEST_SHOP_ID=.*$/m);
  const S=new Function(tid+'\n'+shops+'\nreturn SHOPS.filter(s=>s.id!==TEST_SHOP_ID).map(s=>s.id);')();
  eq(T.SHP_OV_SHOPS,S,'＝SHOPS 去掉測試通路（SUMMARY_SHOPS）'); }

// ── 合併：整月優先 ──
{ const full=[R('A',10,1000,400,100)], first=[R('A',4,400,160,40)], second=[R('A',6,600,240,60),R('B',1,100,40,0)];
  const m=T.shpOvMergeMonth({full,first,second});
  eq(m.source,'full','有整月就用整月'); eq(m.used,['full'],'只用整月'); eq(m.rows.length,1,'不把半月加進來');
  ok(m.rows[0].rev===1000&&m.rows[0].qty===10,'full 跟半月並存不重複');
  eq(m.stockFrom,'full','整月的庫存取整月'); }
// ── 只有半月：上下半月同品號相加 ──
{ const first=[R('A',4,400,160,40,{stock:7}),R('C',1,50,20,0)], second=[R('A',6,600,240,60,{stock:0}),R('B',2,200,80,10)];
  const m=T.shpOvMergeMonth({full:null,first,second});
  eq(m.source,'halves','上＋下'); eq(m.used,['first','second'],'用兩份');
  const a=m.rows.find(r=>r.code==='A');
  ok(a.qty===10&&a.rev===1000&&a.gross===400&&a.adsFee===100&&a.platFee===200,'同品號相加');
  near(a.pureProfit,(160-40-80)+(240-60-120),'純利直接加存好的值');
  eq(m.rows.map(r=>r.code),['A','C','B'],'品號都在');
  eq(a.stock,0,'庫存取下半月那份'); eq(m.rows.find(r=>r.code==='C').stock,null,'下半月沒有的品號 ⇒ 庫存不判');
  eq(m.stockFrom,'second','有下半用下半'); }
{ const m1=T.shpOvMergeMonth({first:[R('A',1,100,40,0)]}); eq(m1.source,'first-only','只有上半'); eq(m1.stockFrom,'first','只有上半 ⇒ 庫存取上半');
  const m2=T.shpOvMergeMonth({second:[R('A',1,100,40,0)],first:[]}); eq(m2.source,'second-only','只有下半（空陣列當沒有）');
  const m3=T.shpOvMergeMonth({}); eq(m3.source,'none','沒有報表'); eq(m3.rows,[],'沒有列'); eq(m3.stockFrom,null,'沒有庫存來源');
  const m4=T.shpOvMergeMonth({full:[],first:[R('A',1,100,40,0)],second:[R('A',1,100,40,0)]}); eq(m4.source,'halves','full 是空陣列 ⇒ 用半月'); }
// fromMobic:false 的列：庫存 0 不是真的 0；品號空白的列保留（第 2 塊修正，見下方）；字串數字照加
{ const m=T.shpOvMergeMonth({full:[R('A',0,0,0,30,{fromMobic:false,stock:0}),R('',1,1,1,0),{code:' B ',qty:'2',rev:'100',gross:'50',adsFee:'0',platFee:'20',pureProfit:'30',fromMobic:true,stock:'3'}]});
  const a=m.rows.find(r=>r.code==='A'), b=m.rows.find(r=>r.code==='B');
  ok(a.fromMobic===false&&a.stock===null,'fromMobic:false 不帶庫存'); eq(m.rows.length,3,'品號空白的列保留');
  ok(b.qty===2&&b.rev===100&&b.pureProfit===30&&b.stock===3,'字串數字、品號 trim'); }

// ── 合計：比率合計後再算 ──
{ const rows=[R('A',1,100,90,0),R('B',1,900,90,0)];   // A 純利 70（70%）、B 純利 −90（−10%）
  const t=tot(rows);
  ok(t.rev===1000&&t.pure===70-90&&t.ads===0&&t.qty===2&&t.plat===200,'合計金額');
  near(t.pureRate,-20/1000*100,'純利率＝合計純利 ÷ 合計營收（不是兩個比率平均）');
  ok(Math.abs(t.pureRate-((70+(-10))/2))>1,'確實不是平均');
  near(tot([R('A',1,1000,500,150)]).adsRate,15,'廣告佔比'); near(tot([R('A',1,1000,500,150)]).grossRate,50,'毛利率');
  const z=tot([]); ok(z.rev===0&&z.pureRate===null&&z.adsRate===null,'沒有營收 ⇒ 比率 null'); }
// ── 四家合計、比上月 ──
{ const a={has:true,totals:tot([R('A',1,1000,500,100)])}, b={has:true,totals:tot([R('B',2,3000,900,300)])}, none={has:false};
  const s=T.shpOvSumShops([a,b,none]);
  ok(s.has&&s.rev===4000&&s.ads===400&&s.qty===3,'四家合計只加有資料的');
  near(s.pureRate,(a.totals.pure+b.totals.pure)/4000*100,'四家純利率合計後再算');
  ok(T.shpOvSumShops([none,none]).has===false,'都沒資料 ⇒ has:false');
  const c=T.shpOvCmp({rev:1100,gross:0,ads:50,pure:-10,qty:10,pureRate:5,adsRate:4,grossRate:null},{rev:1000,gross:0,ads:0,pure:20,qty:8,pureRate:7,adsRate:null,grossRate:30});
  near(c.rev,10,'營收 +10%'); ok(c.ads===null,'上月 0 ⇒ 不算 %'); near(c.pure,-150,'純利 %'); near(c.pureRatePp,-2,'純利率 pp');
  ok(c.adsRatePp===null&&c.grossRatePp===null,'任一邊沒有比率 ⇒ null'); ok(T.shpOvCmp(null,{})===null,'沒有上月 ⇒ null'); }

// ── 分析規則 ──
const OPT={cfg:T.CFG, badAdsMaxH:10, incomplete:false, isLatest:false};
const M=rows=>T.shpOvMergeMonth({full:rows});
const ana=(cur,prev,o)=>T.shpOvAnalysisCalc('好麻吉',cur,prev,Object.assign({},OPT,o||{}));
// 規則 1 賠錢（含只有廣告的列）＋ 規則 B 低效廣告，去重
{ const rows=[R('L1',2,1000,100,200),            // 純利 100−200−200=−300（賠錢、有廣告）
              R('AD',0,0,0,50,{fromMobic:false}), // 只有廣告：純利 −50（賠錢）
              R('BA',5,1000,350,100),             // 純利 350−100−200=50 ⇒ 5%（低效廣告）
              R('OK',5,1000,600,100),             // 30%
              R('NA',5,1000,250,0)];              // 5%、沒有廣告（不是低效廣告）
  const a=ana(M(rows),null);
  eq(a.counts.r1,{n:2,amt:350},'規則 1：pureProfit<0，影響＝虧損');
  eq(a.counts.rB,{n:1,amt:100},'規則 B：有廣告、0≤純利率<門檻，影響＝廣告費');
  const b=ana(M(rows),null,{badAdsMaxH:100});
  ok(b.counts.rB.n===2,'門檻用參數（100% ⇒ BA、OK 都算；NA 沒有廣告不算）');
  // 去重：規則 1 的品號不會再進規則 B（就算門檻寫成負的範圍也不會）
  const c=T.shpOvAnalysisCalc('好麻吉',M([R('L1',2,1000,100,200)]),null,Object.assign({},OPT,{badAdsMaxH:1e9}));
  ok(c.counts.r1.n===1&&c.counts.rB.n===0,'規則 1 與 B 去重');
  ok(ana(M(rows),null,{badAdsMaxH:null}).counts.rB.n===0,'沒有門檻 ⇒ 不跑 B');
  eq(a.suggestions.map(x=>x.key),['r2','r1'],'依影響金額取前 2 則（r2 2,000 > r1 350 > rB 100）');
  ok(/2 項賠錢商品/.test(a.suggestions[1].html),'規則 1 文字'); }
// 規則 2 低淨利高營收：前 20%
{ const rows=[]; for(let i=1;i<=10;i++) rows.push(R('P'+i,1,i*100,i*100*0.25,0));   // 純利率 5%，營收 100～1000
  const a=ana(M(rows),null);
  eq(a.counts.r2,{n:2,amt:1900},'規則 2：前 20%（10 個取 2 個）');
  const b=ana(M([R('H',1,1000,1000*0.35,0)]),null); ok(b.counts.r2.n===0,'15% 不算低淨利'); }
// 規則 3 純利率惡化
{ const prev=M([R('A',10,1000,500,0),R('B',10,1000,500,0),R('C',0,0,0,0)]);            // 30%
  const cur=M([R('A',10,1000,400,0),R('B',10,1000,460,0),R('C',1,100,50,0)]);            // A 20%（跌 10）、B 26%（跌 4）、C 上月沒賣
  const a=ana(cur,prev); eq(a.counts.r3.n,1,'只算跌超過 5pt 的'); near(a.counts.r3.amt,100,'影響＝營收×跌幅');
  ok(ana(cur,prev,{incomplete:true}).counts.r3.n===0,'本月未完 ⇒ 不出規則 3');
  ok(ana(T.shpOvMergeMonth({first:cur.rows}),prev).counts.r3.n===0,'本月只有上半 ⇒ 不出');
  ok(ana(cur,T.shpOvMergeMonth({second:prev.rows})).counts.r3.n===0,'上月只有下半 ⇒ 不出');
  ok(ana(cur,null).counts.r3.n===0,'沒有上月 ⇒ 不出');
  const h=T.shpOvMergeMonth({first:[R('A',5,500,250,0)],second:[R('A',5,500,250,0)]});
  ok(ana(cur,h).counts.r3.n===1,'上月是上＋下半 ⇒ 照算（上月也用整月優先合併）'); }
// 規則 4 斷貨：只在最新一期、fromMobic、有賣、庫存 0
{ const rows=[R('S0',3,300,150,0,{stock:0}),R('S5',3,300,150,0,{stock:5}),R('Z',0,0,0,0,{stock:0}),R('AD',0,0,0,20,{fromMobic:false,stock:0})];
  ok(ana(M(rows),null).counts.r4.n===0,'不是最新一期 ⇒ 不出');
  eq(ana(M(rows),null,{isLatest:true}).counts.r4,{n:1,amt:300},'最新一期：庫存 0 又有賣');
  const h=T.shpOvMergeMonth({first:[R('X',2,200,100,0,{stock:0})],second:[R('X',1,100,50,0,{stock:4})]});
  ok(ana(h,null,{isLatest:true}).counts.r4.n===0,'庫存取下半月那份（4，不算斷貨）');
  const h2=T.shpOvMergeMonth({first:[R('X',2,200,100,0,{stock:4})],second:[R('X',1,100,50,0,{stock:0})]});
  ok(ana(h2,null,{isLatest:true}).counts.r4.n===1,'下半月是 0 ⇒ 斷貨'); }
// 沒有報表、沒有異常
{ const a=ana(T.shpOvMergeMonth({}),null); ok(!a.hasProducts&&a.suggestions.length===0,'沒有報表');
  const b=ana(M([R('OK',5,1000,600,0)]),null); ok(b.noAnomaly&&b.topImpact===0,'本期無異常'); }

// ── 品號空白的列（2026-01～03 有些報表整份都沒有品號）：每列各自保留、不丟，合計跟淨利表五格一樣 ──
{ const first=[R('',3,300,120,10,{name:'甲'}),R('',2,200,80,0,{name:'乙'}),R('A',1,100,40,0)], second=[R('',4,400,160,20,{name:'甲'}),R('A',1,100,40,0)];
  const m=T.shpOvMergeMonth({first,second});
  eq(m.rows.length,4,'空白品號每列一筆、有品號的照合併'); ok(m.rows.filter(r=>r.code==='').length===3,'空白品號不跨半月合併');
  const t=T.shpOvTotals(m.rows); ok(t.rev===1100&&t.qty===11&&t.ads===30,'合計含空白品號的列');
  ok(m.rows.filter(r=>r.code==='').every(r=>r.stock===null),'空白品號不帶庫存');
  const full=T.shpOvMergeMonth({full:[R('',5,500,100,0,{name:'丙'}),R('',1,0,0,50,{name:'丁',fromMobic:false})]});
  eq(full.rows.length,2,'整月整份空白品號也都在'); near(T.shpOvTotals(full.rows).pure,(100-0-100)+(0-50-0),'純利含只有廣告的空白列');
  const a=ana(full,null,{}); ok(a.counts.r1.n===1&&/丁/.test(a.suggestions.find(x=>x.key==='r1').html),'空白品號顯示品名');
  const p=T.shpOvMergeMonth({full:[R('',5,500,300,0,{name:'丙'})]});
  ok(ana(full,p,{}).counts.r3.n===0,'空白品號不比純利率惡化'); }
// ── ts 目錄 → 各家月份：只留四家、測試通路與其他 key 丟掉 ──
{ const m=T.shpOvIndexMonths({'ec|好麻吉|2026/10|second':1,'ec|好麻吉|2026/10|first':2,'ec|維克|2026/09|full':3,'ec|測試通路|2026/10|full':4,
    'ectest|測試通路|2026/10|x':5,'ec|filemeta|好麻吉':6,'ec|玩樂|2026/1|full':7,'ec_notes|好麻吉|2026/10|full':8});
  eq(Object.keys(m),['好麻吉','玩樂','森之旅','維克'],'只有四家'); eq(m['好麻吉'],{'2026-10':['first','second']},'半月排序');
  eq(m['維克'],{'2026-09':['full']},'整月'); eq(m['玩樂'],{},'格式不對的 key 丟掉'); ok(!('測試通路' in m),'測試通路排除'); }
eq(T.shpOvPrevMonth('2026-01'),'2025-12','跨年'); eq(T.shpOvPrevMonth('2026-11'),'2026-10','上個月'); eq(T.shpOvPrevMonth('x'),null,'格式不對');

// ── 期別標示（2026-12-15）：只改字 ──
// 目錄 → source，規則同 shpOvMergeMonth
eq(T.shpOvIndexSource(['first','second','full']),'full','有整月＝full'); eq(T.shpOvIndexSource(['first','second']),'halves','上下都有＝halves');
eq(T.shpOvIndexSource(['first']),'first-only','只有上半'); eq(T.shpOvIndexSource(['second']),'second-only','只有下半');
eq(T.shpOvIndexSource([]),'none','空'); eq(T.shpOvIndexSource(undefined),'none','沒有這個月');
{ const rep={ first:[R('A',1,1,1,0)], second:[R('A',1,1,1,0)] }; [['first'],['second'],['first','second'],['full']].forEach(h=>{
    const r={}; h.forEach(k=>{ r[k]=rep[k]||[R('A',1,1,1,0)]; }); eq(T.shpOvIndexSource(h),T.shpOvMergeMonth(r).source,'目錄 source＝合併 source：'+h.join('+')); }); }
// 下拉括號字
eq(T.shpOvMonthTag(['full','full','full','full']),'','全部整月 ⇒ 不加字');
eq(T.shpOvMonthTag(['full','full','full','halves']),'','有一家整月、別家上下半月 ⇒ 不加字（2026/08 維克）');
eq(T.shpOvMonthTag(['full','first-only','none','none']),'','有一家整月、別家只有上半月 ⇒ 不加字（照原本：任一家整月就只寫月份）');
eq(T.shpOvMonthTag(['halves','halves','halves','none']),'上下半月加總','2026/01：三家上下半月、維克沒報表');
eq(T.shpOvMonthTag(['halves','first-only','none','none']),'上下半月加總','沒有整月、有一家 halves、另一家只有上半月 ⇒ 上下半月加總（半月那家看黃色橫幅）');
eq(T.shpOvMonthTag(['first-only','first-only','none','none']),'只有上半月','只有上半月');
eq(T.shpOvMonthTag(['none','second-only','none','none']),'只有下半月','只有下半月');
eq(T.shpOvMonthTag(['first-only','second-only','none','none']),'只有半個月','不同家各有一個半月 ⇒ 只有半個月（原本會標「上＋下半月」）');
eq(T.shpOvMonthTag(['none','none','none','none']),'','都沒有');
// 灰字
eq(T.shpOvHalvesNote(['好麻吉','玩樂','森之旅']),'好麻吉、玩樂、森之旅：這個月沒有整月報表，數字由上半月＋下半月報表加總，一樣是完整一個月。','灰字只列加總的通路');
eq(T.shpOvHalvesNote([]),'','沒有加總的通路 ⇒ 不顯示');
// 黃色橫幅（只有半月的店）
eq(T.shpOvHalfOnlyTxt('好麻吉','first-only'),'好麻吉 這個月目前只有上半月報表','橫幅：只有上半月');
eq(T.shpOvHalfOnlyTxt('維克','second-only'),'維克 這個月目前只有下半月報表','橫幅：只有下半月');
// 分析卡動銷率後面的字
eq(T.shpOvSrcTag('full'),'','整月不標'); eq(T.shpOvSrcTag('halves'),'','上下半月加總不再標');
eq(T.shpOvSrcTag(T.shpOvMergeMonth({first:[R('A',1,1,1,0)]}).source),'只有上半月','只有上半月');
eq(T.shpOvSrcTag(T.shpOvMergeMonth({second:[R('A',1,1,1,0)]}).source),'只有下半月','只有下半月');
eq(T.shpOvSrcTag('none'),'','沒有報表不標');
// 總銷量小字
ok(T.shpOvQtyMissing([[R('A',0,100,40,0),R('B',0,50,20,0)],[R('C',0,10,1,0)]]),'全部 qty 0 ⇒ 舊報表沒有記錄銷量');
ok(!T.shpOvQtyMissing([[R('A',0,100,40,0)],[R('C',1,10,1,0)]]),'有一列有銷量 ⇒ 不標');
ok(!T.shpOvQtyMissing([[],[]]),'一列都沒有 ⇒ 不標'); ok(!T.shpOvQtyMissing([[{code:'A',qty:'0'},{code:'B'}],[{code:'C',qty:'2'}]]),'字串數字也看');
ok(T.shpOvQtyMissing([[{code:'A',qty:'0'},{code:'B'}]]),'qty 空白當 0');
// 畫面接線（原始碼檢查）：下拉、灰字、分析卡、總銷量都走上面的純函式
{ const fn=name=>{ const i=src.indexOf('function '+name+'('); if(i<0) throw new Error('找不到 '+name); return src.slice(i, src.indexOf('\nfunction ', i+10)); };
  const lab=fn('_shpOvMonthOptLabel'), rend=fn('_shpOvRender');
  ok(/shpOvMonthTag\(/.test(lab)&&/shpOvIndexSource\(/.test(lab),'下拉用 shpOvMonthTag＋shpOvIndexSource');
  ok(!/上＋下半月/.test(lab),'舊字「上＋下半月」拿掉');
  eq((rend.match(/head1\+halvesHtml\+noteHtml/g)||[]).length,2,'灰字在口徑說明那一列下面（有資料、都沒資料兩種）');
  ok(/source==='halves'/.test(rend)&&/shpOvHalvesNote\(/.test(rend),'灰字只列 halves 的店');
  ok(/shpOvSrcTag\(it\.src\)/.test(rend)&&!/SHP_OV_HALF_TXT\[it\.src\]/.test(rend),'分析卡走 shpOvSrcTag');
  ok(/shpOvHalfOnlyTxt\(/.test(rend),'黃色橫幅走 shpOvHalfOnlyTxt');
  ok(/不跟上月比較、不下結論/.test(rend),'黃色橫幅仍寫不跟上月比較、不下結論');
  ok(/舊報表沒有記錄銷量/.test(rend)&&/shpOvQtyMissing\(/.test(rend),'總銷量小字');
  ok(!/style=/.test(rend.replace(/title="[^"]*"/g,'')),'畫面沒有 inline style'); }

console.log('shopee-overview：'+n+' 項通過');

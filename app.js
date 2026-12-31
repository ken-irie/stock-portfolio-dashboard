const palette = ["#4a97ee","#ff8fab","#ffbe55","#45cfae","#7fd0f5",
  "#8fb4ff","#ff9d7a","#a6d66a","#f7d354","#5fd3d3",
  "#f79ac8","#6db3d9","#e0b084","#8fdca4","#a9c4e8","#7cc4ee",
  "#f4a0a0","#a9ddcc","#b9d4f5","#e6c96a"];

let ALL = [];               // 個別表示用（同名合算後）
let RAW = [];               // 読み込んだ全銘柄（口座別・合算前）
let loadedNames = [];       // 読み込み済みファイル名
let groupMode = "individual"; // individual | sector | economic | account | broker
const LIST_EMPTY_DEFAULT="CSVを読み込むと、ここに保有銘柄が一覧表示されます";
let listEmptyMsg=LIST_EMPTY_DEFAULT;   // 銘柄一覧が空のときに出す文言
let curDate="";                        // いま表示している日付（取得失敗時に選択を戻すため）
let showSeq=0;                         // 古い応答が新しい表示を上書きしないための連番
const HIST_BY_DATE=new Map();          // 日付 → 推移エントリ
let drill = null;             // 展開中のグループキー
let sortKey = "value";        // value | pl | name
let sortDir = "desc";         // asc | desc
const NS="http://www.w3.org/2000/svg";

// セクターは sectors.js の SECTOR_MAP（東証33業種 / S&P500 GICS）を参照する。
// この SECTOR は SECTOR_MAP に無い銘柄（S&P500対象外の米国株など）のフォールバック用。
const SECTOR={
  "RPRX":"ヘルスケア","IONQ":"情報技術"
};
// 景気影響：景気敏感 / 景気中立 / ディフェンシブ の3分類
const ECO={
  "8058":"景気敏感","8031":"景気敏感","8035":"景気敏感","6861":"景気敏感","6954":"景気敏感",
  "7974":"景気中立","8766":"景気中立","8306":"景気敏感","9432":"ディフェンシブ","3197":"景気敏感","4755":"景気中立",
  "AAPL":"景気中立","MSFT":"景気中立","NVDA":"景気敏感","AMZN":"景気敏感",
  "DIS":"景気敏感","RPRX":"ディフェンシブ","JNJ":"ディフェンシブ","KO":"ディフェンシブ","PG":"ディフェンシブ",
  "BAC":"景気敏感","GOOG":"景気中立","INTC":"景気敏感","IONQ":"景気敏感","MU":"景気敏感","PLTR":"景気敏感"
};
function classify(d){
  if(d.cat==="fund"){ d.sector="投資信託";
    d.eco=/ゴールド|GOLD/i.test(d.name)?"ディフェンシブ":"景気中立"; }  // 株式インデックス投信は中立扱い
  else if(d.cat==="cash"){ d.sector="現金"; d.eco="ディフェンシブ"; }
  else if(d.cat==="bond"){ d.sector="債券"; d.eco="ディフェンシブ"; }
  else { d.sector=(typeof SECTOR_MAP!=="undefined"&&SECTOR_MAP[d.code])||SECTOR[d.code]||"その他株式";
         d.eco=ECO[d.code]||"景気中立"; }
  if(!d.acct) d.acct="その他";
}
const svg=document.getElementById("donut");
const fmt=n=>n.toLocaleString("ja-JP");
// CSV由来の文字列をHTMLに埋め込む際のエスケープ
const esc=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));

// ===== チャートのホバーツールチップ =====
const tipEl=document.getElementById("tip");
function tipHTML(d,total){
  const pl=d.value-d.cost, pct=d.cost?pl/d.cost*100:0, sg=pl>=0?"+":"";
  const share=total?d.value/total*100:0;
  const sub=d.code==="group"?d.count+"銘柄":(d.code==="other"?"まとめ表示":"");
  const qtyRow=(d.code!=="group"&&d.code!=="現金"&&d.code!=="other"&&d.qty>0)
    ? `<div class="tip-r"><span>保有数量</span><b>${fmt(d.qty)}${d.cat==="fund"?"口":"株"}</b></div>` : "";
  return `<div class="tip-h"><span class="tip-dot" style="background:${d.color}"></span>`+
    `<b>${esc(d.name)}</b>${sub?`<small>${sub}</small>`:""}</div>`+
    `<div class="tip-r"><span>評価額</span><b>¥${fmt(d.value)}</b></div>`+
    `<div class="tip-r"><span>構成比</span><b>${share.toFixed(1)}%</b></div>`+
    qtyRow+
    `<div class="tip-r"><span>取得金額</span><b>¥${fmt(d.cost)}</b></div>`+
    `<div class="tip-r"><span>評価損益</span>`+
    `<b class="${pl>=0?'pos':'neg'}">${sg}¥${fmt(pl)} (${sg}${pct.toFixed(2)}%)</b></div>`;
}
function moveTip(e){
  const pad=14, w=tipEl.offsetWidth, h=tipEl.offsetHeight;
  let x=e.clientX+pad, y=e.clientY+pad;
  if(x+w>window.innerWidth-8)  x=e.clientX-w-pad;
  if(y+h>window.innerHeight-8) y=e.clientY-h-pad;
  tipEl.style.left=x+"px"; tipEl.style.top=y+"px";
}
function showTip(e,d,total){
  tipEl.innerHTML=tipHTML(d,total);
  tipEl.style.display="block";
  moveTip(e);
}
function hideTip(){ tipEl.style.display="none"; }
// 証券の評価額推移グラフ用カード（日付・評価額・評価損益）
function histTipHTML(h){
  const pl=h.total-h.cost, pct=h.cost?pl/h.cost*100:0, sg=pl>=0?"+":"";
  return `<div class="tip-h"><b>${h.date.replace(/-/g,"/")}</b></div>`+
    `<div class="tip-r"><span>評価額</span><b>¥${fmt(h.total)}</b></div>`+
    `<div class="tip-r"><span>評価損益</span>`+
    `<b class="${pl>=0?'pos':'neg'}">${sg}¥${fmt(pl)} (${sg}${pct.toFixed(2)}%)</b></div>`;
}
// ===== スマホ（ホバーできない端末）向け：タップで選んでグラフ下に詳細を出す =====
const touchUI=window.matchMedia("(hover:none)");
const detailEl=document.getElementById("chartDetail");
let selEl=null;
function clearSel(){
  if(selEl) selEl.classList.remove("sel");
  selEl=null;
  svg.classList.remove("has-sel");
  detailEl.hidden=true;
}
function selectItem(el,d,total,canOpen){
  clearSel();
  selEl=el;
  el.classList.add("sel");
  svg.classList.add("has-sel");
  detailEl.innerHTML=tipHTML(d,total)+(canOpen?`<div class="detail-hint">もう一度タップで内訳を表示</div>`:"");
  detailEl.hidden=false;
}
// グラフの外をタップしたら選択を解除する
document.addEventListener("click",()=>{ if(selEl) clearSel(); });

// チャート領域にツールチップイベントを付与
// onOpen はクリックで内訳を開く処理（グループ・合算銘柄のみ）。スマホでは2回目のタップで呼ぶ
function attachTip(el,d,total,onOpen){
  el.setAttribute("data-tap","");
  el.addEventListener("mouseenter",ev=>{ if(!touchUI.matches) showTip(ev,d,total); });
  el.addEventListener("mousemove",ev=>{ if(!touchUI.matches) moveTip(ev); });
  el.addEventListener("mouseleave",hideTip);
  el.addEventListener("click",ev=>{
    if(!touchUI.matches){ if(onOpen) onOpen(); return; }
    ev.stopPropagation();                   // 外側タップの解除処理に届かせない
    if(selEl!==el){ selectItem(el,d,total,!!onOpen); return; }
    if(onOpen) onOpen(); else clearSel();
  });
}

// ===== CSVパーサー（SBI / 楽天 両対応・Shift-JIS） =====
function parseCSVText(text){
  const rows=[]; let row=[], f="", q=false;
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(q){
      if(c==='"'){ if(text[i+1]==='"'){f+='"';i++;} else q=false; }
      else f+=c;
    }else{
      if(c==='"') q=true;
      else if(c===','){ row.push(f); f=""; }
      else if(c==='\r'){}
      else if(c==='\n'){ row.push(f); rows.push(row); row=[]; f=""; }
      else f+=c;
    }
  }
  if(f!==""||row.length){ row.push(f); rows.push(row); }
  return rows;
}
const num=s=>{ const v=parseFloat(String(s||"").replace(/[,\s円口"]/g,"").replace(/USD/gi,"")); return isNaN(v)?0:v; };

// 楽天形式
function parseRakuten(rows){
  const out=[];
  const catMap={"国内株式":"jp","米国株式":"us","中国株式":"us","アセアン株式":"us","投資信託":"fund"};
  let inTbl=false;
  for(const r of rows){
    if(r[0]==="種別"){ inTbl=true; continue; }
    if(!inTbl) continue;
    if(!r[0]||r[0].startsWith("■")) { if(r[0]&&r[0].startsWith("■")) break; continue; }
    if(r[0]==="外貨預り金") continue;             // 外貨預り金（現金）は月次資産Excelの預金側で管理するので取り込まない
    const cat=catMap[r[0]];
    if(!cat) continue;
    const value=num(r[14]), pl=num(r[16]);
    if(value<=0) continue;
    const isFund=(cat==="fund");
    out.push({ name:(r[2]||"").trim(), code:isFund?"投信":(r[1]||"").trim(), value, cost:value-pl, cat, acct:normAcct(r[3]), qty:num(r[4]) });
  }
  return out;
}

// 口座名の正規化（SBI・楽天共通）
function normAcct(s){
  s=(s||"").trim();
  // 楽天は旧枠を「つみたてNISA」と表記する（新NISAは「つみたて投資枠」）
  if(s.includes("旧つみたて")||s.includes("つみたてNISA")) return "旧つみたてNISA";
  if(s.includes("つみたて")) return "NISA(つみたて)";
  if(s.includes("成長")) return "NISA(成長)";
  if(s.includes("特定")) return "特定";
  if(s.includes("一般")) return "一般";
  if(s==="-"||s==="") return "";
  return s;
}

// SBI形式
function parseSBI(rows){
  const out=[]; let mode=null, acct="";
  for(const r of rows){
    const first=(r[0]||"").trim();
    if(first.includes("預り")) acct=normAcct(first);   // セクション見出しから口座を取得
    if(first==="銘柄コード"){ mode="stock"; continue; }
    if(first==="ファンド名"){ mode="fund"; continue; }
    if(r.length<3){ mode=null; continue; }       // タイトル・合計行でリセット
    if(first==="評価額合計"){ mode=null; continue; }
    if(mode==="stock" && /^\d{3,4}$/.test(first)){
      const value=num(r[7]), cost=num(r[6]);
      if(value>0) out.push({name:(r[1]||"").trim(), code:first, value, cost, cat:"jp", acct, qty:num(r[2])});
    }else if(mode==="fund" && first){
      const value=num(r[6]), cost=num(r[5]);
      if(value>0) out.push({name:first, code:"投信", value, cost, cat:"fund", acct, qty:num(r[1])});
    }
  }
  return out;
}

// SBI外国株形式。株式・外貨債券を取り込む。預り金（外貨現金）は月次資産Excelの預金側で管理するので取り込まない。
// 旧形式（株式一覧のみ）は先頭が株式ヘッダーなので stock で開始してそのまま動く。
function parseSBIForeign(rows){
  const out=[];
  let mode="stock";
  for(const r of rows){
    const first=(r[0]||"").trim();
    if(!first) continue;
    // セクション見出し・ヘッダー行でモードを切り替える
    if(first==="外国株式"){ mode="stock"; continue; }
    if(first==="外貨債券"||first==="外貨建債券"){ mode="bond"; continue; }
    if(first==="預り金"){ mode="cash"; continue; }
    if(first==="銘柄名"){ mode = r.includes("ティッカー") ? "stock" : "bond"; continue; }  // 株式/債券のヘッダー
    if(first==="通貨") continue;   // 預り金セクションのヘッダー
    if(mode==="stock"){
      if(r.length<13) continue;
      const value=num(r[12]), cost=num(r[10]);   // 評価額_円換算 / 取得金額_円換算
      if(value>0) out.push({ name:first, code:(r[1]||"").trim(), value, cost, cat:"us", acct:"外国株式", qty:num(r[5]) });
    }else if(mode==="bond"){
      // 銘柄名,保有額面_USD,取得単価,取得為替,外貨建評価額_USD,円換算評価額
      const value=num(r[5]);
      if(value>0){
        const cost=Math.round(num(r[1])*num(r[2])/100*num(r[3]));  // 額面×取得単価%×取得為替
        out.push({ name:first, code:"債券", value, cost:cost>0?cost:value, cat:"bond", acct:"外貨建債券" });
      }
    }
  }
  return out;
}

// SBI外国株「保有証券一覧」画面をコピーしたテキストを取り込む（GPT変換を不要にする）
// 株式・外貨建債券を取り込む。預り金（外貨現金）は月次資産Excelの預金側で管理するので読み飛ばす。
function parseSBIForeignPaste(text){
  // 不可視文字・特殊空白を除去/正規化（コードポイントで判定。貼り付け失敗の主因）
  text=String(text).replace(/[\s\S]/g,ch=>{
    const c=ch.charCodeAt(0);
    if(c===0xFEFF||c===0x200B||c===0x200C||c===0x200D||c===0x2060) return "";  // BOM・ゼロ幅
    if(c===0x2028||c===0x2029) return "\n";                                    // 行・段落区切り
    if(c===0xA0||c===0x2007||c===0x202F||c===0x3000) return " ";               // NBSP・全角空白
    return ch;
  });
  // 空行を除いた行配列（プレーンテキスト形式は各値が空行で区切られる）
  const lines=text.split(/\r?\n/).map(s=>s.trim()).filter(s=>s.length);
  const out=[];
  let mode="stock";
  const MKT=/^([A-Za-z][A-Za-z0-9.\-]*)(NYSE|NASDAQ|NYSEARCA|ARCA|AMEX|BATS|CBOE|OTC)$/;  // 例: BACNYSE
  const yenOf=s=>{ const m=s.match(/^([+\-]?[\d,]+)\s*円$/); return m?parseInt(m[1].replace(/[,+]/g,""),10):null; };
  const usdOf=s=>{ const m=s.match(/^([\d,]+(?:\.\d+)?)\s*USD$/); return m?parseFloat(m[1].replace(/,/g,"")):null; };
  const plainNum=s=>{ const m=s.match(/^([\d,]+(?:\.\d+)?)$/); return m?parseFloat(m[1].replace(/,/g,"")):null; };
  const HEADER=/^(銘柄|現在値|円換算額|保有数量|\(売却注文中\)|取得単価|取得金額|外貨建評価額|円換算評価額|外貨建評価損益|円換算評価損益|金額|%|取引|通貨|保有額面|取得為替|総評価合計|外貨建債券の表示について|現買|現売|積立|買付|売却)$/;
  const nameOf=s=>{ const md=s.match(/\[(.+?)\]/); return md?md[1]:s.replace(/^\*\s*/,"").trim(); };  // Markdownリンク/プレーン両対応

  for(let i=0;i<lines.length;i++){
    const ln=lines[i];
    if(/^外貨建債券/.test(ln)){ mode="bond"; continue; }
    if(/^預り金/.test(ln)){ mode="cash"; continue; }

    // 株式: ティッカー行（BACNYSE 等）を各銘柄の起点にし、直前の行を銘柄名とする
    if(mode==="stock"){
      const mt=ln.match(MKT);
      if(!mt) continue;
      const code=mt[1];
      const name=i>0 ? nameOf(lines[i-1]) : code;
      const yens=[]; let qty=null, j=i+1;
      for(; j<lines.length; j++){
        const l=lines[j];
        if(MKT.test(l) || /^外貨建債券|^預り金/.test(l)) break;
        const y=yenOf(l);
        if(y!==null) yens.push(y);
        else if(qty===null && /^\d{1,7}$/.test(l)) qty=parseInt(l,10);   // 保有数量（"(0)"は括弧付きで除外）
      }
      // yens = [現在値円, 取得単価円, 取得金額円, 円換算評価額, 円換算評価損益]
      if(yens.length>=4 && yens[3]>0)
        out.push({ name, code, value:yens[3], cost:yens[2], cat:"us", acct:"外国株式", qty:qty||0 });
      i=j-1;   // 次銘柄の直前（名前行）へ
      continue;
    }

    // 外貨建債券: ヘッダー語・数値・USD・ティッカー以外の行を銘柄名とみなす
    if(mode==="bond"){
      if(HEADER.test(ln) || usdOf(ln)!==null || yenOf(ln)!==null || plainNum(ln)!==null || MKT.test(ln)) continue;
      const name=nameOf(ln); const nums=[]; let valYen=null, j=i+1;
      for(; j<lines.length; j++){
        const l=lines[j];
        if(/^預り金/.test(l) || HEADER.test(l)) break;
        const y=yenOf(l); if(y!==null){ valYen=y; continue; }   // 円換算評価額
        const u=usdOf(l); if(u!==null){ nums.push(u); continue; }
        const n=plainNum(l); if(n!==null){ nums.push(n); continue; }
        break;   // 次の銘柄名などで終了
      }
      // nums = [保有額面USD, 取得単価, 取得為替, 外貨建評価額USD]
      if(valYen>0){
        const cost = nums.length>=3 ? Math.round(nums[0]*nums[1]/100*nums[2]) : valYen;
        out.push({ name, code:"債券", value:valYen, cost:cost>0?cost:valYen, cat:"bond", acct:"外貨建債券" });
      }
      i=j-1;
      continue;
    }

  }
  out.forEach(d=>d.broker="SBI");
  return out;
}

function parseCSV(text){
  const rows=parseCSVText(text);
  let out, broker="SBI";
  if(text.includes("保有商品詳細")||text.includes("銘柄コード・ティッカー")){ out=parseRakuten(rows); broker="楽天"; }
  else if(text.includes("評価額_円換算")||text.includes("ティッカー,市場")){ out=parseSBIForeign(rows); }  // SBI外国株
  else { out=parseSBI(rows); }
  out.forEach(d=>d.broker=broker);          // 証券会社を記録
  return out;
}

// 表記ゆれの正規化（全角英数→半角、スペース・中黒・＆を除去）
function normName(s){
  s=(s||"").replace(/[！-～]/g,ch=>String.fromCharCode(ch.charCodeAt(0)-0xFEE0));
  return s.replace(/[\s　・･&]/g,"").toUpperCase();
}
// 同一銘柄の判定キー（コードがあるものはコード、投信・現金は正規化した名前）
function mergeKey(d){
  const hasCode=d.code && d.code!=="投信" && d.code!=="現金";
  return (hasCode ? d.code : normName(d.name))+"|"+d.cat;
}
const asciiCount=s=>(String(s).match(/[\x20-\x7e]/g)||[]).length;

// 同一銘柄を合算（証券会社をまたいで1銘柄にまとめる）
function mergeHoldings(arr){
  const map=new Map();
  for(const d of arr){
    const key=mergeKey(d);
    if(map.has(key)){
      const e=map.get(key);
      e.value+=d.value; e.cost+=d.cost; e.qty=(e.qty||0)+(d.qty||0);
      e.brokers.add(d.broker);
      if(asciiCount(d.name)>asciiCount(e.name)) e.name=d.name;  // 半角表記を優先
    }
    else { const e={...d}; e.brokers=new Set([d.broker]); map.set(key,e); }
  }
  return [...map.values()].map(e=>{
    e.brokers=[...e.brokers].filter(Boolean);
    e.multi=e.brokers.length>1;                 // 複数の証券会社で保有 → 展開可能
    e.broker=e.multi?null:e.brokers[0];
    return e;
  });
}

// 銘柄1つの証券会社別内訳（展開時の子行）
function brokerChildren(d){
  let base = curFilter==="all" ? RAW : RAW.filter(x=>x.cat===curFilter);
  const key=mergeKey(d);
  base = base.filter(x=>mergeKey(x)===key);
  const map=new Map();
  for(const x of base){
    const k=x.broker||"その他";
    if(map.has(k)){ const e=map.get(k); e.value+=x.value; e.cost+=x.cost; e.qty=(e.qty||0)+(x.qty||0); }
    else map.set(k,{name:k, code:x.code, cat:x.cat, value:x.value, cost:x.cost, qty:x.qty||0, broker:null});
  }
  return [...map.values()].sort((a,b)=>b.value-a.value);
}

function setData(arr){
  arr.forEach(classify);                        // セクター・景気・口座を付与
  RAW = arr.filter(d=>d.value>0);
  ALL = mergeHoldings(RAW).filter(d=>d.value>0);
  ALL.sort((a,b)=>b.value-a.value);
  ALL.forEach((d,i)=>{ d.color=palette[i%palette.length]; });
  // フィルターを全てにリセット
  curFilter="all";
  document.querySelectorAll(".fpill").forEach(x=>x.classList.toggle("on",x.dataset.cat==="all"));
  render();
}

// グルーピング軸のキー関数
function groupField(mode){
  return mode==="sector"?(d=>d.sector) : mode==="economic"?(d=>d.eco)
       : mode==="broker"?(d=>d.broker) : (d=>d.acct);
}
const GROUP_LABEL={individual:"個別",broker:"証券会社",sector:"セクター",economic:"景気影響",account:"口座"};

// グルーピング（セクター / 景気影響 / 口座 / 証券会社）
function groupBy(arr,mode){
  const keyFn = groupField(mode);
  const map=new Map();
  for(const d of arr){
    const k=keyFn(d)||"その他";
    let e=map.get(k);
    if(!e){ e={name:k, code:"group", value:0, cost:0, brands:new Set(), cat:d.cat}; map.set(k,e); }
    e.value+=d.value; e.cost+=d.cost; e.brands.add(mergeKey(d));  // 同一銘柄は1銘柄として数える
  }
  const out=[...map.values()];
  out.forEach(e=>{ e.count=e.brands.size; delete e.brands; });
  out.sort((a,b)=>b.value-a.value);
  const BROKER_COLOR={"SBI":"#7d9bff","楽天":"#ff8585"};
  out.forEach((d,i)=>d.color=(mode==="broker"&&BROKER_COLOR[d.name])||palette[i%palette.length]);
  return out;
}

// 状態
let curFilter="all";
let curView="donut";
let otherPct=2;               // この%以下のスライスを[その他]に集約（0で無効）

// ラベルの折り返し（全角=1 / 半角=0.55 換算で1行8文字相当、最大2行）
function wrapLabel(s){
  const w=ch=>ch.charCodeAt(0)<256?0.55:1;
  const width=t=>[...t].reduce((a,ch)=>a+w(ch),0);
  const MAX=8, lines=[];
  // 1行に収まらないときは「(」や空白の位置で折り返し、名前の途中で切れないようにする
  if(width(s)>MAX){
    for(let i=s.length-1;i>0;i--){
      if(s[i]!=="(" && s[i]!==" ") continue;
      const a=s.slice(0,i).trim(), b=s.slice(i).trim();
      if(width(a)<=MAX+0.5 && width(b)<=MAX+0.5) return [a,b];   // 区切りで折れるなら少しのはみ出しは許す
    }
  }
  let cur="", len=0;
  for(const ch of s){
    if(len+w(ch)>MAX){
      lines.push(cur); cur=""; len=0;
      if(lines.length===2){ lines[1]=lines[1].slice(0,-1)+"…"; return lines; }
    }
    cur+=ch; len+=w(ch);
  }
  if(cur) lines.push(cur);
  return lines;
}

function svgText(p,tgt){
  const t=document.createElementNS(NS,"text");
  for(const k in p){ if(k!=="t") t.setAttribute(k,p[k]); }
  t.textContent=p.t; (tgt||svg).appendChild(t); return t;
}

// ===== ドーナツ描画 =====
// 構成タブと資産全体タブで共通の作り（扇・扇内の比率・左右の引き出しラベル）。中央の文字は呼び出し側で書く
// onPath(path,d) で扇ごとのホバー・クリックを付ける
const RING={cx:260, cy:210};
// スマホ幅では引き出しラベルを出さず、円を大きく描く（名前は円の下の一覧で見せる）
const ringNarrow=window.matchMedia("(max-width:640px)");
function drawRing(tgt,data,total,onPath){
  // 左右にラベル列の余白を確保しつつドーナツは大きく保つ
  const narrow=ringNarrow.matches;
  const {cx,cy}=RING, rOut=160, rIn=98;
  tgt.setAttribute("viewBox",narrow?`${cx-rOut-4} ${cy-rOut-4} ${2*rOut+8} ${2*rOut+8}`:"-30 -10 580 460");
  function arc(cx,cy,r,a0,a1){
    const p0=[cx+r*Math.cos(a0), cy+r*Math.sin(a0)];
    const p1=[cx+r*Math.cos(a1), cy+r*Math.sin(a1)];
    const large=(a1-a0)>Math.PI?1:0; return {p0,p1,large};
  }
  let ang=-Math.PI/2; const labelData=[];
  data.forEach(d=>{
    const frac=d.value/total;
    // 100%（銘柄1つ）だと始点=終点で円弧が消えるため、ごく僅かに欠けさせて描く
    const sweep=Math.min(frac*2*Math.PI, 2*Math.PI-0.0005);
    const a0=ang, a1=a0+sweep; ang+=frac*2*Math.PI;
    const o=arc(cx,cy,rOut,a0,a1), i=arc(cx,cy,rIn,a1,a0);
    const path=document.createElementNS(NS,"path");
    path.setAttribute("d",
      `M${o.p0[0]} ${o.p0[1]} A${rOut} ${rOut} 0 ${o.large} 1 ${o.p1[0]} ${o.p1[1]} `+
      `L${i.p0[0]} ${i.p0[1]} A${rIn} ${rIn} 0 ${o.large} 0 ${i.p1[0]} ${i.p1[1]} Z`);
    path.setAttribute("fill",d.color);
    path.setAttribute("stroke","#ffffff");
    path.setAttribute("stroke-width","2.5");
    onPath(path,d);
    tgt.appendChild(path);
    if(frac*100>=3){
      const mid=(a0+a1)/2, lr=(rOut+rIn)/2;
      svgText({x:cx+lr*Math.cos(mid),y:cy+lr*Math.sin(mid),fill:"#10233f",
        "font-size":15,"font-weight":700,"font-family":"'M PLUS Rounded 1c'","text-anchor":"middle",
        "dominant-baseline":"central",t:(frac*100).toFixed(1)},tgt);
    }
    labelData.push({d,mid:(a0+a1)/2,frac});
  });
  if(narrow) return;
  // 引き出しラベル（左右の列に整列・重なり自動回避・全文表示は折り返し）
  const sides={L:[],R:[]};
  labelData.filter(l=>l.frac*100>=3).forEach(l=>{
    const right=Math.cos(l.mid)>=0;
    const showCode=(l.d.code&&l.d.code!=="投信"&&l.d.code!=="現金"&&l.d.code!=="group"&&l.d.code!=="other");
    const lines=wrapLabel(showCode?`${l.d.name}(${l.d.code})`:l.d.name);
    sides[right?"R":"L"].push({...l, right, lines, y:cy+(rOut+10)*Math.sin(l.mid)});
  });
  function spread(arr){
    arr.sort((a,b)=>a.y-b.y);
    const top=8, bot=430;
    for(let i=1;i<arr.length;i++){
      const need=arr[i-1].lines.length>1?34:22;   // 2行ラベルは間隔を広く
      if(arr[i].y-arr[i-1].y<need) arr[i].y=arr[i-1].y+need;
    }
    if(arr.length){
      const lastH=arr[arr.length-1].lines.length>1?13:0;
      const over=arr[arr.length-1].y+lastH-bot; if(over>0) arr.forEach(o=>o.y-=over);
      const under=top-arr[0].y;                 if(under>0) arr.forEach(o=>o.y+=under);
    }
  }
  spread(sides.L); spread(sides.R);
  function drawSide(arr){
    arr.forEach(l=>{
      const x1=cx+rOut*Math.cos(l.mid), y1=cy+rOut*Math.sin(l.mid);
      const xMid=cx+(rOut+14)*Math.cos(l.mid);
      const colX=cx+(l.right?1:-1)*(rOut+14);   // ラベル列のドーナツ側端。折れ点より内側にすると線が折り返す
      const line=document.createElementNS(NS,"polyline");
      line.setAttribute("points",`${x1},${y1} ${xMid},${l.y} ${colX},${l.y}`);
      line.setAttribute("fill","none");
      line.setAttribute("stroke",l.d.color);
      line.setAttribute("stroke-width","1.4");
      tgt.appendChild(line);
      const dot=document.createElementNS(NS,"circle");
      dot.setAttribute("cx",colX);dot.setAttribute("cy",l.y);dot.setAttribute("r","2.6");
      dot.setAttribute("fill",l.d.color);tgt.appendChild(dot);
      l.lines.forEach((ln,li)=>{
        svgText({x:l.right?colX+7:colX-7,y:l.y+li*13,fill:"#182a47","font-size":12,"font-weight":600,
          "text-anchor":l.right?"start":"end","dominant-baseline":"central",t:ln},tgt);
      });
    });
  }
  drawSide(sides.L); drawSide(sides.R);
}

// スマホ幅で円の下に出す名前と割合の一覧（PC幅ではCSSで隠す）
const legendEl=document.getElementById("ringLegend");
function renderLegend(data,total){
  legendEl.innerHTML=data.map(d=>
    `<div class="ring-row"><i style="background:${d.color}"></i><span>${esc(d.name)}</span>`+
    `<em>${(d.value/total*100).toFixed(1)}%</em></div>`).join("");
}
ringNarrow.addEventListener("change",()=>render());

function renderDonut(data,total,totalCost,totalPL,totalPct){
  renderLegend(data,total);
  drawRing(svg,data,total,(path,d)=>{
    let onOpen=null;
    if(d.code==="group"||d.multi){
      const key=d.code==="group" ? d.name : mergeKey(d);
      path.style.cursor="pointer";
      onOpen=()=>{ drill = drill===key ? null : key; render(); };
    }
    attachTip(path,d,total,onOpen);
  });
  const {cx,cy}=RING;
  // 中央
  const sg=totalPL>=0?"+":"", col=totalPL>=0?"#0e9463":"#dd3355";
  svgText({x:cx,y:cy-26,fill:"#6b7c96","font-size":14,"font-weight":600,"font-family":"'M PLUS Rounded 1c'","text-anchor":"middle",t:"証券の評価額"});
  svgText({x:cx,y:cy+4,fill:"#182a47","font-size":24,"font-weight":800,"font-family":"'M PLUS Rounded 1c'","text-anchor":"middle",t:fmt(total)+" 円"});
  svgText({x:cx,y:cy+30,fill:col,"font-size":16,"font-weight":700,"font-family":"'M PLUS Rounded 1c'","text-anchor":"middle",t:`${sg}${fmt(totalPL)}円`});
  svgText({x:cx,y:cy+50,fill:col,"font-size":15,"font-weight":700,"font-family":"'M PLUS Rounded 1c'","text-anchor":"middle",t:`(${sg}${totalPct.toFixed(1)}%)`});
}

// ===== ツリーマップ描画（squarified） =====
function renderTreemap(data,total){
  const W=520,H=440;
  svg.setAttribute("viewBox",`0 0 ${W} ${H}`);
  // 面積比でsquarify
  const items=data.map(d=>({d,area:d.value/total*W*H}));
  function worst(row,w){
    const s=row.reduce((a,b)=>a+b.area,0);
    const mx=Math.max(...row.map(r=>r.area)), mn=Math.min(...row.map(r=>r.area));
    return Math.max((w*w*mx)/(s*s),(s*s)/(w*w*mn));
  }
  let x=0,y=0,w=W,h=H, rest=items.slice(), row=[];
  const placed=[];
  function layoutRow(row,x,y,w,h,horizontal){
    const s=row.reduce((a,b)=>a+b.area,0);
    let off=0;
    row.forEach(r=>{
      if(horizontal){ const rh=r.area/s*h; placed.push({d:r.d,x,y:y+off,w,h:rh}); off+=rh; }
      else { const rw=r.area/s*w; placed.push({d:r.d,x:x+off,y,w:rw,h}); off+=rw; }
    });
  }
  while(rest.length){
    // 短辺に沿って行を作る（squarified簡易版）
    const len=Math.min(w,h);
    row=[]; let i=0;
    while(i<rest.length){
      const trial=row.concat([rest[i]]);
      if(row.length===0 || worst(trial,len)<=worst(row,len)){ row.push(rest[i]); i++; }
      else break;
    }
    const s=row.reduce((a,b)=>a+b.area,0);
    if(w>=h){ const rw=s/h; layoutRow(row,x,y,rw,h,true); x+=rw; w-=rw; }
    else { const rh=s/w; layoutRow(row,x,y,w,rh,false); y+=rh; h-=rh; }
    rest=rest.slice(row.length);
  }
  placed.forEach(p=>{
    const r=document.createElementNS(NS,"rect");
    r.setAttribute("x",p.x+1.5);r.setAttribute("y",p.y+1.5);
    r.setAttribute("width",Math.max(0,p.w-3));r.setAttribute("height",Math.max(0,p.h-3));
    r.setAttribute("rx",6);r.setAttribute("fill",p.d.color);
    attachTip(r,p.d,total);
    svg.appendChild(r);
    const pct=p.d.value/total*100;
    if(p.w>70&&p.h>34){
      const nm=p.d.name.length>10?p.d.name.slice(0,9)+"…":p.d.name;
      svgText({x:p.x+10,y:p.y+22,fill:"#10233f","font-size":13,"font-weight":700,"font-family":"'M PLUS Rounded 1c'",t:nm});
      svgText({x:p.x+10,y:p.y+40,fill:"#10233f","font-size":12,"font-weight":700,"font-family":"'M PLUS Rounded 1c'",t:pct.toFixed(1)+"%"});
    } else if(p.w>40&&p.h>20){
      svgText({x:p.x+6,y:p.y+18,fill:"#10233f","font-size":11,"font-weight":700,"font-family":"'M PLUS Rounded 1c'",t:pct.toFixed(1)+"%"});
    }
  });
}

// ===== 銘柄ロゴ =====
// logos/<証券コード>.png があれば色の丸の代わりに表示する。無い銘柄は丸のまま
const logoCache=new Map();   // コード → 読み込みの Promise（無いことも覚えて、再描画のたびに取りに行かない）
function loadLogo(code){
  if(!logoCache.has(code)) logoCache.set(code,new Promise(resolve=>{
    const img=new Image();
    img.onload=()=>resolve(img.src);
    img.onerror=()=>resolve(null);
    img.src=`logos/${code}.png`;
  }));
  return logoCache.get(code);
}
function setLogo(mark,d){
  // 投信・債券・現金・グループはコードが会社を指さないので対象外
  if(!/^[0-9A-Za-z.]{1,8}$/.test(d.code)||d.code==="group") return;
  loadLogo(d.code).then(src=>{
    if(!src) return;
    mark.innerHTML=`<img src="${src}" alt="">`;
    mark.classList.add("has-logo");
    mark.style.borderColor=d.color;   // グラフの色との対応は枠で残す
  });
}

// ===== サマリー＆一覧 =====
function renderSidebar(data,total,totalCost,totalPL,totalPct){
  const maxVal=Math.max(...data.map(d=>d.value),1);
  const sign=totalPL>=0?"+":"";
  const empty=ALL.length===0;
  document.getElementById("summary").innerHTML=`
    <div class="hero"><div class="lab">${curFilter==="all"?"証券の評価額":"絞込 評価額"}</div><div class="hero-num">${empty?'–':'¥'+fmt(total)}</div></div>
    <div class="metrics">
      <div class="stat"><div class="lab">取得金額</div><div class="num">${empty?'–':'¥'+fmt(totalCost)}</div></div>
      <div class="stat"><div class="lab">評価損益</div><div class="num ${totalPL>=0?'pos':'neg'}">${empty?'–':sign+'¥'+fmt(totalPL)}</div></div>
      <div class="stat"><div class="lab">損益率</div><div class="num ${totalPL>=0?'pos':'neg'}">${empty||!totalCost?'–':sign+totalPct.toFixed(1)+'%'}</div></div>
    </div>`;
  const titleEl=document.getElementById("listTitle");
  const arrow=k=> sortKey===k ? (sortDir==="desc"?" ▼":" ▲") : "";
  titleEl.innerHTML=`<span class="ltitle">保有銘柄一覧</span>`+
    `<span class="sortctl">`+
    `<span class="sortlab">並び替え</span>`+
    `<button data-k="value" class="${sortKey==="value"?"on":""}">金額${arrow("value")}</button>`+
    `<button data-k="pl" class="${sortKey==="pl"?"on":""}">損益${arrow("pl")}</button>`+
    `<button data-k="name" class="${sortKey==="name"?"on":""}">名前${arrow("name")}</button>`+
    `</span><small id="cnt"></small>`;
  titleEl.querySelectorAll(".sortctl button").forEach(b=>{
    b.addEventListener("click",()=>{
      const k=b.dataset.k;
      if(sortKey===k){ sortDir = sortDir==="desc"?"asc":"desc"; }
      else { sortKey=k; sortDir = k==="name"?"asc":"desc"; }
      render();
    });
  });
  document.getElementById("cnt").textContent=
    `全${data.length}${groupMode==="individual"?"銘柄":"グループ"}`;
  const list=document.getElementById("list");
  list.innerHTML="";
  if(!data.length){
    const msg = ALL.length===0 ? listEmptyMsg : "該当する銘柄はありません";
    list.innerHTML=`<div style="padding:48px 24px;text-align:center;color:#6b7c96;font-size:14px;">${msg}</div>`;
    return;
  }
  // 1行を生成
  function buildRow(d,label,baseTotal,baseMax,child,expanded){
    const pl=d.value-d.cost, plp=d.cost?pl/d.cost*100:0;
    const cls=pl>=0?"pos":"neg", s=pl>=0?"+":"";
    const w=(d.value/baseMax*100).toFixed(1);
    const pct=(d.value/baseTotal*100).toFixed(1);
    const qtyTxt = (d.code!=="group"&&d.code!=="現金"&&d.qty>0)
      ? `・<i class="qty">${fmt(d.qty)}${d.cat==="fund"?"口":"株"}</i>` : "";
    const sub = d.code==="group"?d.count+"銘柄"
      :(d.code==="投信"?"投資信託":d.code==="現金"?"外貨預り金":d.code==="債券"?"外貨建債券":esc(d.code))
        +qtyTxt
        +(d.multi?` <em class="bk bk-both">合計</em>`
          :(d.broker?` <em class="bk bk-${d.broker==="SBI"?"sbi":d.broker==="楽天"?"rk":"both"}">${d.broker}</em>`:""));
    const el=document.createElement("div");
    const openable=(d.code==="group"||d.multi)&&!child;
    el.className="row"+(child?" child":"")+(openable?" clickable":"");
    el.innerHTML=`
      <span class="rank">${label}</span>
      <span class="mark"><span class="dot" style="background:${d.color}"></span></span>
      <div class="nm"><b>${esc(d.name)}${openable?`<span class="caret${expanded?" open":""}">›</span>`:""}</b><span>${sub}</span></div>
      <div class="barwrap"><div class="bar"><i style="width:${w}%;background:${d.color}"></i></div></div>
      <span class="pct-chip">${pct}%</span>
      <div class="val"><b>¥${fmt(d.value)}</b>
        <span class="${cls}">${s}${fmt(pl)} (${s}${plp.toFixed(1)}%)</span></div>`;
    if(!child) setLogo(el.querySelector(".mark"),d);
    return el;
  }
  sortHoldings(data).forEach((d,idx)=>{
    const isGroup=(d.code==="group");
    const key=isGroup ? d.name : mergeKey(d);
    const expanded=(isGroup||d.multi) && drill===key;
    const el=buildRow(d, idx+1, total, maxVal, false, expanded);
    if(isGroup||d.multi){
      el.addEventListener("click",()=>{ drill = drill===key ? null : key; render(); });
    }
    list.appendChild(el);
    // 展開：グループは配下の銘柄、合算銘柄は証券会社別の内訳
    if(expanded){
      let kids;
      if(isGroup){
        const kf=groupField(groupMode);
        let base = curFilter==="all" ? RAW : RAW.filter(x=>x.cat===curFilter);
        base = base.filter(x=>(kf(x)||"その他")===d.name);
        kids=sortHoldings(mergeHoldings(base).filter(x=>x.value>0));
      }else{
        kids=brokerChildren(d);
      }
      const kMax=Math.max(...kids.map(x=>x.value),1);
      kids.forEach((kd,i)=>{ kd.color=d.color; list.appendChild(buildRow(kd, i+1, d.value, kMax, true, false)); });
    }
  });
}

// 並び替え（名前順 / 金額順 / 損益順）
function sortHoldings(arr){
  const dir = sortDir==="asc"?1:-1;
  const a=arr.slice();
  if(sortKey==="name")      a.sort((x,y)=>x.name.localeCompare(y.name,"ja")*dir);
  else if(sortKey==="pl")   a.sort((x,y)=>((x.value-x.cost)-(y.value-y.cost))*dir);
  else                      a.sort((x,y)=>(x.value-y.value)*dir);
  return a;
}

// ===== 再描画 =====
function render(){
  let data;
  if(groupMode==="individual"){
    data = curFilter==="all" ? ALL : ALL.filter(d=>d.cat===curFilter);
  }else{
    const base = curFilter==="all" ? RAW : RAW.filter(d=>d.cat===curFilter);
    data = groupBy(base, groupMode);   // ドーナツ・サマリーは常にグループ表示
  }
  const total=data.reduce((s,d)=>s+d.value,0);
  const totalCost=data.reduce((s,d)=>s+d.cost,0);
  const totalPL=total-totalCost;
  const totalPct=totalCost?totalPL/totalCost*100:0;
  // しきい値以下のスライスを[その他]へ集約（グラフのみ・一覧は全銘柄表示）
  let chartData=data;
  if(otherPct>0 && data.length>1 && total>0){
    const small=data.filter(d=>d.value/total*100<=otherPct);
    if(small.length>1){
      chartData=data.filter(d=>d.value/total*100>otherPct).concat([{
        name:"その他", code:"other",
        value:small.reduce((s,d)=>s+d.value,0),
        cost:small.reduce((s,d)=>s+d.cost,0),
        color:"#c3d0e0"
      }]);
    }
  }
  svg.innerHTML="";
  legendEl.innerHTML="";
  hideTip();                          // 再描画時に出しっぱなしを防ぐ
  clearSel();
  const gLabel=GROUP_LABEL[groupMode];
  document.getElementById("chartMode").textContent=
    (curView==="treemap"?"ツリーマップ":"ドーナツ")+" / "+(groupMode==="individual"?"個別":gLabel+"別");
  if(data.length===0){
    svg.setAttribute("viewBox","0 0 520 440");
    const msg = ALL.length===0 ? "右上の「CSV読込」からデータを読み込んでください" : "該当する銘柄はありません";
    svgText({x:260,y:210,fill:"#6b7c96","font-size":15,"font-weight":600,"font-family":"'M PLUS Rounded 1c'","text-anchor":"middle",t:msg});
  } else if(curView==="treemap"){
    renderTreemap(chartData,total);
  } else {
    renderDonut(chartData,total,totalCost,totalPL,totalPct);
  }
  renderSidebar(data,total,totalCost,totalPL,totalPct);
}

// ===== イベント =====
// フィルター
document.querySelectorAll(".fpill").forEach(b=>{
  b.addEventListener("click",()=>{
    document.querySelectorAll(".fpill").forEach(x=>x.classList.remove("on"));
    b.classList.add("on");
    curFilter=b.dataset.cat;
    drill=null;
    render();
  });
});
// [その他]集約スライダー
const othRange=document.getElementById("othRange");
const othCap=document.getElementById("othCap");
othRange.addEventListener("input",()=>{
  otherPct=parseFloat(othRange.value)||0;
  othCap.textContent = otherPct>0
    ? `[その他]にまとめる基準：${otherPct.toFixed(1)}%以下`
    : "[その他]にまとめる：無効";
  render();
});
// ツリーマップ / ドーナツ切替
const tmBtn=document.querySelector(".treemap-btn");
tmBtn.addEventListener("click",()=>{
  curView = curView==="donut" ? "treemap" : "donut";
  tmBtn.textContent = curView==="donut" ? "ツリーマップ" : "ドーナツ表示";
  render();
});
// 表示軸タブ（個別 / セクター / 景気影響 / 口座）
const GROUP_BY_LABEL={"個別":"individual","証券会社":"broker","セクター":"sector","景気影響":"economic","口座":"account"};
document.querySelectorAll(".seg button").forEach(b=>{
  b.addEventListener("click",()=>{
    document.querySelectorAll(".seg button").forEach(x=>x.classList.remove("on"));
    b.classList.add("on");
    groupMode = GROUP_BY_LABEL[b.textContent.trim()] || "individual";
    drill=null;
    render();
  });
});

// CSV読み込み（SBI / 楽天・複数可・Shift-JIS）
// 同じ種別（SBI/楽天/SBI外国株）のファイルは最新の読み込みで置き換え、二重計上を防ぐ
document.getElementById("file").addEventListener("change",async(e)=>{
  const files=[...e.target.files];
  if(!files.length) return;
  const srcEl=document.getElementById("src");
  srcEl.textContent="読み込み中…";
  const failed=[];
  for(const f of files){
    try{
      const buf=await f.arrayBuffer();
      // UTF-8として妥当ならUTF-8、不正バイトがあればShift-JIS（証券会社CSVはどちらもあり得る）
      let text;
      try{ text=new TextDecoder("utf-8",{fatal:true}).decode(buf); }
      catch{ text=new TextDecoder("shift-jis").decode(buf); }
      const parsed=parseCSV(text);
      const kind=text.includes("保有商品詳細")?"楽天":(text.includes("評価額_円換算")?"SBI外国株":"SBI");
      if(!parsed.length){ failed.push(`${f.name}（銘柄0件）`); continue; }  // 空の読み込みで既存データを消さない
      const fd=fileDate(f.name,text);   // ファイル名・内容から基準日を推定
      const dummy=/dummy|demo|sample/i.test(f.name);   // デモ用ファイルは推移に記録しない
      LOADED.set(kind,{
        label:`${f.name}（${kind}:${parsed.length}件）`,
        rows:parsed, date:fd, dummy,
        weak:fd?null:(f.lastModified?isoLocal(f.lastModified):null)
      });
    }catch(err){ failed.push(`${f.name}（読込失敗）`); }
  }
  rebuildFromLoaded(failed);   // 蓄積した全種別から再集計
  e.target.value="";
});

// LOADED（種別ごとの読み込み結果）からポートフォリオを再構成する共通処理
function rebuildFromLoaded(failed){
  failed=failed||[];
  RAW=[]; const labels=[], strong=[], weak=[];
  for(const v of LOADED.values()){
    RAW=RAW.concat(v.rows); labels.push(v.label);
    if(v.date) strong.push(v.date); else if(v.weak) weak.push(v.weak);
  }
  loadedNames=labels.concat(failed);
  const srcEl=document.getElementById("src");
  if(RAW.length){
    listEmptyMsg=LIST_EMPTY_DEFAULT;        // 過去日表示の文言を持ち越さない
    setData(RAW);
    const anyDummy=[...LOADED.values()].some(v=>v.dummy);   // 1つでもデモなら推移に記録しない
    const dataDate=strong.length ? strong.reduce((a,b)=>a>b?a:b)
                 : (weak.length ? weak.reduce((a,b)=>a>b?a:b) : null);
    showSeq++;                              // 読み戻し中の表示切り替えを無効化する
    if(!anyDummy){
      saveSnapshot(dataDate);               // 資産推移にデータ基準日で記録（デモ時はスキップ）
      curDate=dataDate||isoLocal();
      buildDateSelector(loadHist());        // 今読み込んだ日付を含めて作り直す
      const sel=document.getElementById("dateSel");
      if(sel) sel.value=curDate;
    }
    srcEl.textContent=loadedNames.join(" / ")
      +(anyDummy?"｜デモ（推移に記録しません）":(dataDate?`｜基準日 ${dataDate.replace(/-/g,"/")}`:""));
    srcEl.style.color="#182a47";
  }else{
    srcEl.textContent=failed.length?failed.join(" / "):"保有銘柄を検出できませんでした";
  }
}

// SBI外国株の画面コピーを取り込む（貼り付けモーダルから呼ぶ）
function importForeignPaste(text){
  const parsed=parseSBIForeignPaste(text);
  if(!parsed.length) return 0;
  const dummy=/dummy|demo|sample/i.test(text);
  LOADED.set("SBI外国株",{
    label:`貼り付け（SBI外国株:${parsed.length}件）`,
    rows:parsed, date:null, dummy,
    weak:isoLocal()   // 画面コピーには日付が無いので今日を基準日に
  });
  rebuildFromLoaded([]);
  return parsed.length;
}

// SBI外国株 貼り付けモーダル
const pasteModal=document.getElementById("pasteModal");
const pasteArea=document.getElementById("pasteArea");
document.getElementById("pasteBtn").addEventListener("click",()=>{
  pasteArea.value=""; pasteModal.hidden=false; pasteArea.focus();
});
document.getElementById("pasteClose").addEventListener("click",()=>{ pasteModal.hidden=true; });
pasteModal.addEventListener("click",e=>{ if(e.target===pasteModal) pasteModal.hidden=true; });  // 背景クリックで閉じる
document.addEventListener("keydown",e=>{ if(e.key==="Escape"&&!pasteModal.hidden) pasteModal.hidden=true; });
document.getElementById("pasteRun").addEventListener("click",()=>{
  const n=importForeignPaste(pasteArea.value);
  if(n>0){ pasteModal.hidden=true; }
  else alert("SBI外国株の保有情報を読み取れませんでした。\n外国株「保有証券一覧」画面の一覧部分をコピーして貼り付けてください。");
});

// データリセット
// ログアウトは、ログインのある公開版（Worker中継）でだけ出す
const logoutBtn=document.getElementById("logout");
logoutBtn.hidden=!(window.SUPABASE_CONFIG&&window.SUPABASE_CONFIG.proxy);
logoutBtn.addEventListener("click",async()=>{
  try{
    const res=await fetch("/api/logout",{method:"POST"});
    if(res.ok){ location.href="/login"; return; }
  }catch{}
  alert("ログアウトできませんでした。通信状態を確認して、もう一度お試しください。");
});

document.getElementById("reset").addEventListener("click",()=>{
  showSeq++;                        // 取得中の表示切り替えを無効化する
  RAW=[]; loadedNames=[]; LOADED.clear();
  listEmptyMsg=LIST_EMPTY_DEFAULT;
  curDate="";
  setData([]);
  curView="donut";
  document.querySelector(".treemap-btn").textContent="ツリーマップ";
  const sel=document.getElementById("dateSel");
  if(sel) sel.value="";
  const srcEl=document.getElementById("src");
  srcEl.textContent="CSV未読み込み";
  srcEl.style.color="";
});

// ===== 資産全体（月次資産Excel） =====
const MA_KEY="kabu_monthly_assets_v1";
let maLocalWrite=false;     // 起動後にExcelを読み込んだか（DBからの読み戻しで上書きしないため）
const taSvg=document.getElementById("taSvg");
const taDetail=document.getElementById("taDetail");
let taRange=12;             // 表示期間（月数、0=全期間）
let taW=1040;
let TBARS=[];               // ホバー・タップ検索用の棒の座標
let taSel=-1;               // スマホでタップ中の棒（TBARSの添字）
let MIXPARTS=[];            // ホバー用の円グラフの扇
let mixSel=null;            // スマホでタップ中の円グラフの扇
let mixSeq=0;               // 円グラフの描画の順番（古い取得結果で上書きしないため）
const mixCache=new Map();   // 円グラフ用：CSVの日 → DBから取った明細
let provDB=null;            // 暫定の棒用：DBから取った、最後の記録日より後で最新のCSVの日の明細 {date, rows}
const provLocal=new Map();  // 暫定の棒用：この画面で読み込んだCSVの日 → 明細（nullは削除した日）。DBより優先する

function loadMA(){
  try{ const a=JSON.parse(localStorage.getItem(MA_KEY)); return Array.isArray(a)?a:[]; }
  catch{ return []; }
}
function saveMA(rows){ try{ localStorage.setItem(MA_KEY,JSON.stringify(rows)); }catch{} }

// 暫定の棒と比率の内訳に使う明細（手元とDBのうち、最新のCSVの日のもの）
function provHoldings(){
  const src=new Map();
  if(provDB) src.set(provDB.date,provDB.rows);
  for(const [d,rows] of provLocal){ if(rows) src.set(d,rows); else src.delete(d); }
  const d=[...src.keys()].sort().pop();
  return d ? src.get(d).map(r=>({date:d,broker:r.broker,code:r.code,cat:r.cat,value:r.value})) : [];
}
function setProvLocal(day,rows){ provLocal.set(day,rows); renderTotal(); }

// 最新のCSVの日の明細を、DBから取っておく（暫定の棒は最後の記録日より後の日だけを使う）
async function loadProvFromDB(){
  const months=combineMonthly(loadMA());
  if(!months.length||!sbEnabled()) return;
  const h=loadHist().filter(x=>x.n).pop();
  if(!h||provLocal.has(h.date)) return;
  const rows=await sbLoadHoldings(h.date);
  if(rows&&loadHist().some(x=>x.date===h.date)) provDB={date:h.date,rows};   // 取得中に削除された日は使わない
}

function taMsg(t){ document.getElementById("taInfo").textContent=t; }
const yen=v=>"¥"+fmt(Math.round(v));
const posSum=m=>ASSET_CATS.reduce((s,c)=>s+Math.max(0,m.cats[c.key]),0);

function taTipHTML(m){
  const head=m.provisional
    ? `<b>${m.date.replace(/-/g,"/")} 暫定</b><small>CSV ${m.date.replace(/-/g,"/")} ＋ Excel ${m.baseDate.replace(/-/g,"/")}</small>`
    : `<b>${m.date.replace(/-/g,"/")}</b>`;
  return `<div class="tip-h">${head}</div>`+
    ASSET_CATS.filter(c=>m.cats[c.key]).map(c=>
      `<div class="tip-r"><span><span class="tip-dot" style="background:${c.color}"></span>${c.label}</span>`+
      `<b>${yen(m.cats[c.key])}</b></div>`).join("")+
    `<div class="tip-r"><span>合計</span><b>${yen(m.total)}</b></div>`;
}

function taClearSel(){
  TBARS.forEach(b=>b.g.classList.remove("sel"));
  taSel=-1;
  taSvg.classList.remove("has-sel");
  taDetail.hidden=true;
}

// 指定日以前で一番近い、明細のあるCSVの日
function mixCsvDate(date){
  const days=new Set(loadHist().filter(x=>x.n).map(x=>x.date));
  for(const [d,rows] of provLocal){ if(rows) days.add(d); else days.delete(d); }
  return [...days].filter(d=>d<=date).sort().pop()||null;
}
// CSVの日の明細。取得に失敗したらnull
async function mixCsvRows(d){
  if(provLocal.get(d)) return provLocal.get(d);
  if(provDB&&provDB.date===d) return provDB.rows;
  if(!sbEnabled()) return [];
  if(!mixCache.has(d)){
    const rows=await sbLoadHoldings(d);
    if(!rows) return null;
    mixCache.set(d,rows);
  }
  return mixCache.get(d);
}

// 棒を選んでいればその日、選んでいなければExcelの最新月の内訳を出す
async function renderMix(){
  const seq=++mixSeq;
  const bar=taSel>=0 ? TBARS[taSel].m : null;
  const months=combineMonthly(loadMA());
  const date=bar ? bar.date : (months.length?months[months.length-1].date:"");
  let holdings;
  if(bar&&bar.provisional) holdings=provHoldings();
  else{
    const d=mixCsvDate(date);
    const rows=d ? await mixCsvRows(d) : [];
    if(seq!==mixSeq) return;
    if(!rows&&bar){ taSelect(-1); return; }           // 取得失敗 → 選択を戻して最新の内訳を出す
    holdings=(rows||[]).map(r=>({date:d,broker:r.broker,code:r.code,cat:r.cat,value:r.value}));
    if(!bar&&!holdings.length) holdings=provHoldings();
  }
  const m=portfolioMix(loadMA(),holdings,bar&&bar.provisional?{date:bar.baseDate,provisional:true}:{date});
  if(!m){ document.getElementById("taMix").innerHTML=""; return; }
  const headDate=(bar&&bar.provisional?bar.date:m.date).replace(/-/g,"/");
  const head=bar&&bar.provisional
    ? `${headDate} 暫定の内訳（Excel ${m.date.replace(/-/g,"/")} ＋ 証券は ${headDate} のCSV）`
    : `${headDate} 時点の内訳${m.holdDate?`（証券は ${m.holdDate.replace(/-/g,"/")} のCSVの構成比で按分）`:""}`;
  const parts=PF_CATS.map(c=>({c,v:Math.max(0,m.cats[c.key])})).filter(x=>x.v>0);
  const sum=parts.reduce((s,x)=>s+x.v,0)||1;
  document.getElementById("taMix").innerHTML=
    `<div class="ta-mixhead">${head}</div>`+
    `<div class="ta-mixbody"><div class="donut-wrap ta-donutwrap"><svg class="donut ta-donut" role="img" aria-label="資産クラス別の比率"></svg>`+
    `<div class="chart-detail ta-mixdetail" hidden></div></div><div class="ta-mixlist">${parts.map(x=>
      `<div class="ta-mixrow"><i style="background:${x.c.color}"></i><span>${x.c.label}</span>`+
      `<b>${yen(x.v)}</b><em>${(x.v/sum*100).toFixed(1)}%</em></div>`).join("")}</div></div>`;
  mixSel=null;
  drawMixDonut(document.querySelector("#taMix .ta-donut"),parts,sum);
}

// 比率の円グラフ。ポートフォリオ構成タブのドーナツと同じ drawRing で描く
function drawMixDonut(el,parts,sum){
  const data=parts.map(x=>({name:x.c.label,color:x.c.color,value:x.v}));
  drawRing(el,data,sum,(path,d)=>{ path.dataset.i=data.indexOf(d); path.setAttribute("data-tap",""); });
  const {cx,cy}=RING;
  svgText({x:cx,y:cy-16,fill:"#6b7c96","font-size":14,"font-weight":600,"font-family":"'M PLUS Rounded 1c'","text-anchor":"middle",t:"資産全体"},el);
  svgText({x:cx,y:cy+14,fill:"#182a47","font-size":24,"font-weight":800,"font-family":"'M PLUS Rounded 1c'","text-anchor":"middle",t:fmt(Math.round(sum))+" 円"},el);
  MIXPARTS=parts.map(x=>({...x,share:x.v/sum*100}));
}
const taMixEl=document.getElementById("taMix");
const mixPath=e=>e.target.closest&&e.target.closest("#taMix path[data-i]");
function mixTipHTML(x){
  return `<div class="tip-h"><span class="tip-dot" style="background:${x.c.color}"></span><b>${x.c.label}</b></div>`+
    `<div class="tip-r"><span>金額</span><b>${yen(x.v)}</b></div>`+
    `<div class="tip-r"><span>構成比</span><b>${x.share.toFixed(1)}%</b></div>`;
}
taMixEl.addEventListener("mousemove",e=>{
  if(touchUI.matches) return;
  const p=mixPath(e);
  if(!p){ hideTip(); return; }
  tipEl.innerHTML=mixTipHTML(MIXPARTS[+p.dataset.i]);
  tipEl.style.display="block";
  moveTip(e);
});
taMixEl.addEventListener("mouseleave",()=>{ if(!touchUI.matches) hideTip(); });

// スマホ：ポートフォリオ構成のドーナツと同じく、タップで選んでグラフ下に詳細を出す
function mixClearSel(){
  if(!mixSel) return;
  mixSel.classList.remove("sel");
  mixSel.ownerSVGElement.classList.remove("has-sel");
  taMixEl.querySelector(".ta-mixdetail").hidden=true;
  mixSel=null;
}
taMixEl.addEventListener("click",e=>{
  if(!touchUI.matches) return;
  const p=mixPath(e);
  if(!p||p===mixSel){ mixClearSel(); return; }
  mixClearSel();
  mixSel=p;
  p.classList.add("sel");
  p.ownerSVGElement.classList.add("has-sel");
  const det=taMixEl.querySelector(".ta-mixdetail");
  det.innerHTML=mixTipHTML(MIXPARTS[+p.dataset.i]);
  det.hidden=false;
});
// グラフの外をタップしたら選択を解除する
document.addEventListener("click",e=>{ if(mixSel&&!mixPath(e)) mixClearSel(); });

function renderTotal(){
  const all=combineMonthly(loadMA());
  taClearSel();
  taSvg.innerHTML=""; TBARS=[];
  const sp=histNarrow.matches;
  const W=sp?420:1040, H=sp?300:280, padL=sp?8:24, padR=sp?86:92, padT=14, padB=sp?40:44;
  const fs=sp?14:11.5;
  taW=W;
  taSvg.setAttribute("viewBox",`0 0 ${W} ${H}`);
  const dEl=document.getElementById("taDate"), tEl=document.getElementById("taTotal"),
        fEl=document.getElementById("taDiff"), pEl=document.getElementById("taDiffP");
  if(!all.length){
    dEl.textContent="–"; tEl.textContent="–"; fEl.textContent="–"; pEl.textContent="";
    fEl.className=""; pEl.className="";
    document.getElementById("taRange").textContent="";
    showPeriodDiff("taPeriod");
    document.getElementById("taMix").innerHTML="";
    svgText({x:W/2,y:H/2,fill:"#6b7c96","font-size":14,"font-weight":600,
      "font-family":"'M PLUS Rounded 1c'","text-anchor":"middle",
      t:"資産Excelを読み込むと、預金なども含めた資産全体を表示します"},taSvg);
    return;
  }
  const last=all[all.length-1], prev=all[all.length-2];
  dEl.textContent=last.date.replace(/-/g,"/");
  tEl.textContent=fmt(Math.round(last.total))+"円";
  if(prev){
    const d=last.total-prev.total, pct=prev.total?d/prev.total*100:0, sg=d>=0?"+":"";
    fEl.textContent=sg+fmt(Math.round(d))+"円";
    pEl.textContent=sg+pct.toFixed(1)+"%";
    fEl.className=pEl.className=d>=0?"pos":"neg";
  }else{
    fEl.textContent="–"; pEl.textContent=""; fEl.className=""; pEl.className="";
  }
  renderMix();
  // 期間は最新の記録日から数える（Excelの更新が止まっていても空にならないように）
  let list=all;
  if(taRange){
    const [y,m,d]=last.date.split("-").map(Number);
    const cut=isoLocal(new Date(y,m-1-taRange,d).getTime());
    list=all.filter(x=>x.date>cut);
  }
  showPeriodDiff("taPeriod","総資産",list[0],last);   // 暫定の棒は含めない
  // 最後の記録日より後にCSVがあれば、右端に「暫定」の棒を足す（総資産・前月比はExcelの値のまま）
  const prov=provisionalMonth(loadMA(),provHoldings());
  if(prov) list=[...list,prov];
  document.getElementById("taRange").textContent=
    list[0].date.replace(/-/g,"/")+" ～ "+last.date.replace(/-/g,"/")+(prov?"（暫定 "+prov.date.replace(/-/g,"/")+"）":"");
  // 棒は長さで金額を表すので下限は0円のまま。上限と目盛りは500万円単位
  const UNIT=5000000;
  const units=Math.max(1,Math.ceil(Math.max(...list.map(posSum))*1.05/UNIT));
  const gridStep=UNIT*Math.ceil(units/8);           // 目盛り線は多くても8区間
  const top=Math.ceil(units*UNIT/gridStep)*gridStep;
  const Y=v=>padT+(1-v/top)*(H-padT-padB);
  for(let v=0;v<=top;v+=gridStep){
    const y=Y(v);
    const ln=document.createElementNS(NS,"line");
    ln.setAttribute("x1",padL);ln.setAttribute("x2",W-padR);
    ln.setAttribute("y1",y);ln.setAttribute("y2",y);
    ln.setAttribute("stroke","#e6eef7");
    taSvg.appendChild(ln);
    svgText({x:W-padR+8,y,fill:"#6b7c96","font-size":fs,"font-family":"'M PLUS Rounded 1c'",
      "text-anchor":"start","dominant-baseline":"central",
      t: v===0 ? "0円" : fmt(Math.round(v/10000))+"万円"},taSvg);
  }
  const slot=(W-padL-padR)/list.length, bw=Math.max(2,Math.min(36,slot*0.66));
  list.forEach((m,i)=>{
    const cx=padL+slot*(i+0.5);
    const g=document.createElementNS(NS,"g");
    g.setAttribute("class",m.provisional?"ta-bar ta-prov":"ta-bar");
    let acc=0;
    for(const c of ASSET_CATS){
      const v=Math.max(0,m.cats[c.key]);   // 負の値（SBI預金の差し引き）は棒に描かない
      if(!v) continue;
      const r=document.createElementNS(NS,"rect");
      r.setAttribute("x",cx-bw/2); r.setAttribute("width",bw);
      r.setAttribute("y",Y(acc+v)); r.setAttribute("height",Math.max(0,Y(acc)-Y(acc+v)));
      r.setAttribute("fill",c.color);
      g.appendChild(r);
      acc+=v;
    }
    taSvg.appendChild(g);
    TBARS.push({x:cx,g,m});
  });
  const step=Math.max(1,Math.ceil(list.length/(sp?4:6)));
  list.forEach((m,i)=>{
    const toLast=list.length-1-i;
    if(toLast && (i%step!==0 || slot*toLast<fs*3.5)) return;   // 右端のラベルと重なる位置のものは出さない
    svgText({x:padL+slot*(i+0.5),y:H-padB+26,fill:"#6b7c96","font-size":fs-0.5,"font-family":"'M PLUS Rounded 1c'",
      "text-anchor":"middle",t:m.provisional?"暫定":m.date.slice(2,7).replace("-","/")},taSvg);
  });
}

function taNearest(e){
  const r=taSvg.getBoundingClientRect();
  const x=(e.clientX-r.left)/r.width*taW;
  let best=null;
  for(const b of TBARS) if(!best||Math.abs(b.x-x)<Math.abs(best.x-x)) best=b;
  return best;
}
taSvg.addEventListener("mousemove",e=>{
  if(touchUI.matches||!TBARS.length) return;
  tipEl.innerHTML=taTipHTML(taNearest(e).m);
  tipEl.style.display="block";
  moveTip(e);
});
taSvg.addEventListener("mouseleave",()=>{ if(!touchUI.matches) hideTip(); });
// 棒を選ぶと他を暗くして、ドーナツをその日の内訳にする（スマホはグラフ下に金額も出す）。-1で解除
function taSelect(i){
  taClearSel();
  if(i>=0){
    const b=TBARS[i];
    taSel=i;
    b.g.classList.add("sel");
    taSvg.classList.add("has-sel");
    if(touchUI.matches){
      taDetail.innerHTML=taTipHTML(b.m);
      taDetail.hidden=false;
    }
  }
  renderMix();
}
taSvg.addEventListener("click",e=>{
  if(!TBARS.length) return;
  const i=TBARS.indexOf(taNearest(e));
  taSelect(i===taSel?-1:i);                 // 同じ棒をもう一度押すと最新に戻す
});

document.querySelectorAll("#taSeg button").forEach(b=>{
  b.addEventListener("click",()=>{
    document.querySelectorAll("#taSeg button").forEach(x=>x.classList.remove("on"));
    b.classList.add("on");
    taRange=parseInt(b.dataset.r,10)||0;
    renderTotal();
  });
});

document.getElementById("xlsxFile").addEventListener("change",async e=>{
  const f=e.target.files[0];
  e.target.value="";                        // 同じファイルを選び直しても反応させる
  if(!f) return;
  if(!window.XLSX){ taMsg("Excel読み込み用のライブラリを読み込めませんでした（ネット接続を確認してください）"); return; }
  let res;
  try{
    const wb=XLSX.read(await f.arrayBuffer(),{cellDates:true});
    res=parseAssetSheets(workbookToSheets(wb));
  }catch(err){
    console.warn("[assets] failed to read workbook", err);
    taMsg("Excelファイルを読み込めませんでした");
    return;
  }
  if(!res.rows.length){ taMsg("『〇〇〇〇年度　資産』シートが見つかりませんでした"); return; }
  saveMA(res.rows);
  maLocalWrite=true;
  renderTotal();
  taMsg(res.years+"年度分・"+res.months+"か月を取り込みました");
  sbSaveMonthlyAssets(res.rows);            // DB保存は待たない（失敗時は「DB同期失敗」表示）
  loadProvFromDB().then(renderTotal);       // 記録日が変わったので、暫定の棒に使うCSVの日を選び直す
});

// ===== 資産推移（CSV読込時にブラウザへ自動記録） =====
const HIST_KEY="kabu_asset_history_v1";
let histLocalWrite=false;   // 起動後に手元で履歴を書き換えたか（DBからの読み戻しで上書きしないため）
const histSvg=document.getElementById("histSvg");
// スマホ幅では縦長の比率・大きめの文字で描く（幅が切り替わったら描き直す）
const histNarrow=window.matchMedia("(max-width:640px)");
let histW=1040;

function loadHist(){
  try{ const a=JSON.parse(localStorage.getItem(HIST_KEY)); return Array.isArray(a)?a:[]; }
  catch{ return []; }
}

const pad2=n=>String(n).padStart(2,"0");
// ローカル時刻基準のYYYY-MM-DD（toISOStringはUTCで日付がずれるため使わない）
function isoLocal(t){
  const d=t?new Date(t):new Date();
  return d.getFullYear()+"-"+pad2(d.getMonth()+1)+"-"+pad2(d.getDate());
}
function validDate(s){
  const m=s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if(!m) return false;
  const mo=+m[2], dy=+m[3];
  return mo>=1&&mo<=12&&dy>=1&&dy<=31&&s<=isoLocal();
}
// ファイル名 → CSV冒頭 の順でデータ基準日を推定（見つからなければnull）
function fileDate(name,text){
  let m=name.match(/20\d{6}/);
  if(m){ const s=m[0], d=s.slice(0,4)+"-"+s.slice(4,6)+"-"+s.slice(6,8); if(validDate(d)) return d; }
  m=name.match(/(20\d{2})[-_.](\d{1,2})[-_.](\d{1,2})/);
  if(m){ const d=m[1]+"-"+pad2(m[2])+"-"+pad2(m[3]); if(validDate(d)) return d; }
  m=text.slice(0,2000).match(/(20\d{2})[\/年.-](\d{1,2})[\/月.-](\d{1,2})/);
  if(m){ const d=m[1]+"-"+pad2(m[2])+"-"+pad2(m[3]); if(validDate(d)) return d; }
  return null;
}
let LOADED=new Map();  // 種別(SBI/楽天/SBI外国株) → {label, rows, date, weak}

function saveSnapshot(dateStr){
  if(!RAW.length) return;
  const total=RAW.reduce((s,d)=>s+d.value,0);
  const cost =RAW.reduce((s,d)=>s+d.cost,0);
  const day=dateStr||isoLocal();
  const hist=loadHist().filter(h=>h.date!==day);   // 同日の記録は上書き
  hist.push({date:day,total,cost,n:RAW.length});   // セレクタの「明細なし」判定に使う
  hist.sort((a,b)=>a.date.localeCompare(b.date));
  try{ localStorage.setItem(HIST_KEY,JSON.stringify(hist)); }catch{}
  renderHistory();
  histLocalWrite=true;                             // 読み戻しより手元の読み込みを優先する
  sbSaveSnapshot({date:day,total,cost,rows:RAW});   // DB保存は待たない（描画をネットワークに引きずられないため）
  setProvLocal(day,RAW);                           // 資産全体の暫定の棒にもすぐ反映する
}

let histRange=0;   // 表示期間（月数、0=全期間）
let HPTS=[];       // ホバー検索用の点座標

function histFiltered(){
  const hist=loadHist();
  if(!histRange) return hist;
  const c=new Date(); c.setMonth(c.getMonth()-histRange);
  const cut=isoLocal(c.getTime());   // UTC変換だと日付境界がずれるためローカル基準
  return hist.filter(h=>h.date>=cut);
}

// 詳細バー（日付・評価額・評価損益）の表示更新
// 表示期間の最初の記録からの増減。比べる相手がないときは何も出さない
function showPeriodDiff(id,name,base,cur){
  const lEl=document.getElementById(id+"L"), vEl=document.getElementById(id);
  if(!base||!cur||cur.date<=base.date){ lEl.textContent=""; vEl.textContent=""; vEl.className=""; return; }
  const d=cur.total-base.total;
  lEl.textContent=`${name}の増減（${base.date.replace(/-/g,"/")}から）`;
  vEl.textContent=(d>=0?"+":"")+fmt(Math.round(d))+"円";
  vEl.className=d>=0?"pos":"neg";
}

function histShow(h){
  showPeriodDiff("hPeriod","評価額",histFiltered()[0],h);
  const dEl=document.getElementById("hDate"),
        tEl=document.getElementById("hTotal"),
        pEl=document.getElementById("hPL"),
        rEl=document.getElementById("hPLp");
  if(!h){
    dEl.textContent="–"; tEl.textContent="–";
    pEl.textContent="–"; rEl.textContent="";
    pEl.className=""; rEl.className="";
    return;
  }
  const pl=h.total-h.cost, pct=h.cost?pl/h.cost*100:0, sg=pl>=0?"+":"";
  dEl.textContent=h.date.replace(/-/g,"/");
  tEl.textContent=fmt(h.total)+"円";
  pEl.textContent=sg+fmt(pl)+"円";
  rEl.textContent=sg+pct.toFixed(2)+"%";
  pEl.className=pl>=0?"pos":"neg";
  rEl.className=pl>=0?"pos":"neg";
}

// 推移グラフの縦軸。表示中の値が収まるように、上限と下限を500万円単位で決める
function histScale(values){
  const UNIT=5000000;
  const min=Math.min(...values), max=Math.max(...values);
  const pad=(max-min)*0.05;                       // 線が枠に張り付かないための余白
  const lo=Math.max(0,Math.floor((min-pad)/UNIT)*UNIT);
  const hi=Math.max(lo+UNIT,Math.ceil((max+pad)/UNIT)*UNIT);
  const n=(hi-lo)/UNIT;
  const step=n<=1 ? UNIT/5 : n<=2 ? UNIT/2 : UNIT*Math.ceil(n/5);   // 目盛り線の間隔
  return {lo,hi:lo+Math.ceil((hi-lo)/step)*step,step};
}

function renderHistory(){
  const all=loadHist();
  const hist=histFiltered();
  const info=document.getElementById("histInfo");
  const rangeEl=document.getElementById("hRange");
  histSvg.innerHTML=""; HPTS=[];
  const sp=histNarrow.matches;
  const W=sp?420:1040, H=sp?340:320, padL=sp?8:24, padR=sp?86:92, padT=sp?34:26, padB=sp?34:42;
  const fs=sp?14:11.5;   // 目盛り・凡例の文字サイズ
  histW=W;
  histSvg.setAttribute("viewBox",`0 0 ${W} ${H}`);
  // 前回比（全期間の最新2件で計算）
  if(all.length>=2){
    const d=all[all.length-1].total-all[all.length-2].total, sg=d>=0?"+":"";
    info.textContent=`前回比 ${sg}${fmt(d)}円`;
    info.classList.toggle("pos",d>=0); info.classList.toggle("neg",d<0);
  }else{
    info.textContent=all.length?"記録1件目（次回の読み込みから折れ線になります）":"";
    info.classList.remove("pos","neg");
  }
  rangeEl.textContent=hist.length
    ? hist[0].date.replace(/-/g,"/")+" ～ "+hist[hist.length-1].date.replace(/-/g,"/") : "";
  if(!hist.length){
    histShow(null);
    svgText({x:W/2,y:H/2,fill:"#6b7c96","font-size":14,"font-weight":600,
      "font-family":"'M PLUS Rounded 1c'","text-anchor":"middle",
      t: all.length ? "この期間の記録はありません"
                    : "CSVを読み込むと自動で記録され、証券の評価額推移がここに表示されます"},histSvg);
    return;
  }
  const last=hist[hist.length-1];
  histShow(last);
  // スケール（Xは日付、Yは表示中の値に合わせた範囲・右軸）
  const t0=new Date(hist[0].date).getTime();
  const span=Math.max(new Date(last.date).getTime()-t0,1);
  const X=h=>padL+((new Date(h.date).getTime()-t0)/span)*(W-padL-padR);
  const {lo,hi,step:gridStep}=histScale(hist.flatMap(h=>[h.total,h.cost]));
  const Y=v=>padT+(1-(v-lo)/(hi-lo))*(H-padT-padB);
  histSvg.innerHTML=
    `<defs><linearGradient id="hgrad" x1="0" y1="0" x2="0" y2="1">`+
    `<stop offset="0" stop-color="#e08a2e" stop-opacity=".18"/>`+
    `<stop offset="1" stop-color="#e08a2e" stop-opacity=".04"/></linearGradient></defs>`;
  // 横グリッド＋右側の金額目盛り
  for(let v=lo;v<=hi;v+=gridStep){
    const y=Y(v);
    const ln=document.createElementNS(NS,"line");
    ln.setAttribute("x1",padL);ln.setAttribute("x2",W-padR);
    ln.setAttribute("y1",y);ln.setAttribute("y2",y);
    ln.setAttribute("stroke","#e6eef7");
    histSvg.appendChild(ln);
    svgText({x:W-padR+8,y,fill:"#6b7c96","font-size":fs,"font-family":"'M PLUS Rounded 1c'",
      "text-anchor":"start","dominant-baseline":"central",
      t: v===0 ? "0円" : fmt(Math.round(v/10000))+"万円"},histSvg);
  }
  // 日付ラベル（YY/MM・間引いて最大6個程度）
  const step=Math.max(1,Math.ceil(hist.length/(sp?4:6)));
  let prevLabel="";
  hist.forEach((h,i)=>{
    if(i%step!==0 && i!==hist.length-1) return;
    const lb=h.date.slice(2,7).replace("-","/");
    if(lb===prevLabel) return;                     // 同じ月に記録が多いと、同じラベルが並ぶため
    prevLabel=lb;
    svgText({x:X(h),y:H-padB+20,fill:"#6b7c96","font-size":fs-0.5,"font-family":"'M PLUS Rounded 1c'",
      // 両端の日付は内側に寄せて、枠からはみ出さないようにする
      "text-anchor":i===0?"start":i===hist.length-1?"end":"middle",t:lb},histSvg);
  });
  const y0=Y(lo);                                   // 面の下端は軸の下限
  const ptsT=hist.map(h=>`${X(h)},${Y(h.total)}`);
  const ptsC=hist.map(h=>`${X(h)},${Y(h.cost)}`);
  if(hist.length>=2){
    // 取得金額（元本）の面
    const area=document.createElementNS(NS,"path");
    area.setAttribute("d",`M${ptsC.join(" L")} L${X(last)},${y0} L${X(hist[0])},${y0} Z`);
    area.setAttribute("fill","url(#hgrad)");
    histSvg.appendChild(area);
    const lc=document.createElementNS(NS,"polyline");
    lc.setAttribute("points",ptsC.join(" "));
    lc.setAttribute("fill","none");lc.setAttribute("stroke","#e08a2e");
    lc.setAttribute("stroke-width","1.5");lc.setAttribute("stroke-opacity",".7");
    histSvg.appendChild(lc);
    // 評価額（実線）
    const lt=document.createElementNS(NS,"polyline");
    lt.setAttribute("points",ptsT.join(" "));
    lt.setAttribute("fill","none");lt.setAttribute("stroke","#1d6fd8");
    lt.setAttribute("stroke-width","2.6");
    lt.setAttribute("stroke-linejoin","round");lt.setAttribute("stroke-linecap","round");
    histSvg.appendChild(lt);
  }
  // 記録点＋ホバー座標の登録
  hist.forEach(h=>{
    const x=X(h), y=Y(h.total);
    HPTS.push({x,y,h});
    const c=document.createElementNS(NS,"circle");
    c.setAttribute("cx",x);c.setAttribute("cy",y);
    c.setAttribute("r",h===last?4.5:3);
    c.setAttribute("fill","#1d6fd8");
    c.setAttribute("stroke","#ffffff");c.setAttribute("stroke-width","1.5");
    histSvg.appendChild(c);
  });
  // ホバー用クロスヘア（mousemoveで移動）
  const cross=document.createElementNS(NS,"line");
  cross.setAttribute("id","hCross");
  cross.setAttribute("y1",padT);cross.setAttribute("y2",H-padB);
  cross.setAttribute("stroke","#1d6fd8");cross.setAttribute("stroke-width","1.2");
  cross.setAttribute("stroke-dasharray","3 3");cross.style.display="none";
  histSvg.appendChild(cross);
  const cdot=document.createElementNS(NS,"circle");
  cdot.setAttribute("id","hCursorDot");
  cdot.setAttribute("r","5.5");cdot.setAttribute("fill","none");
  cdot.setAttribute("stroke","#1d6fd8");cdot.setAttribute("stroke-width","2");
  cdot.style.display="none";
  histSvg.appendChild(cdot);
  // 凡例
  svgText({x:padL,y:sp?16:12,fill:"#1d6fd8","font-size":fs,"font-weight":600,
    "font-family":"'M PLUS Rounded 1c'",t:"― 評価額"},histSvg);
  svgText({x:padL+(sp?92:78),y:sp?16:12,fill:"#e08a2e","font-size":fs,"font-weight":600,
    "font-family":"'M PLUS Rounded 1c'",t:"▨ 取得金額（元本）"},histSvg);
}

histNarrow.addEventListener("change",()=>renderHistory());

// 履歴クリア
document.getElementById("histClear").addEventListener("click",()=>{
  if(!loadHist().length) return;
  if(confirm("証券の評価額推移の記録をすべて削除しますか？（保存済みの記録も削除されます）")){
    showSeq++;                                       // 取得中の表示切り替えを無効化する
    localStorage.removeItem(HIST_KEY);
    renderHistory();
    histLocalWrite=true;                             // 読み戻しで消した履歴が復活しないようにする
    curDate="";
    buildDateSelector(loadHist());                   // 消した日付を選べないようにする
    provDB=null; provLocal.clear(); mixCache.clear(); renderTotal();   // 資産全体の暫定の棒も消す
    sbDeleteAll();
  }
});

// 期間切替（直近3ヶ月 / 半年 / 1年 / 全期間）
document.querySelectorAll("#histSeg button").forEach(b=>{
  b.addEventListener("click",()=>{
    document.querySelectorAll("#histSeg button").forEach(x=>x.classList.remove("on"));
    b.classList.add("on");
    histRange=parseInt(b.dataset.r,10)||0;
    renderHistory();
  });
});

// グラフ上のホバーで縦線カーソル＋詳細バー更新＋カード表示
histSvg.addEventListener("mousemove",e=>{
  if(!HPTS.length){ hideTip(); return; }
  const r=histSvg.getBoundingClientRect();
  const x=(e.clientX-r.left)/r.width*histW;
  let best=HPTS[0];
  for(const p of HPTS) if(Math.abs(p.x-x)<Math.abs(best.x-x)) best=p;
  const ch=document.getElementById("hCross"), cd=document.getElementById("hCursorDot");
  if(ch){ ch.setAttribute("x1",best.x); ch.setAttribute("x2",best.x); ch.style.display=""; }
  if(cd){ cd.setAttribute("cx",best.x); cd.setAttribute("cy",best.y); cd.style.display=""; }
  histShow(best.h);
  if(histNarrow.matches) return;         // スマホはカードがグラフを覆うので、上の詳細バーだけ更新する
  tipEl.innerHTML=histTipHTML(best.h);   // マウス位置にカード表示
  tipEl.style.display="block";
  moveTip(e);
});
histSvg.addEventListener("mouseleave",()=>{
  const ch=document.getElementById("hCross"), cd=document.getElementById("hCursorDot");
  if(ch) ch.style.display="none";
  if(cd) cd.style.display="none";
  hideTip();
  const f=histFiltered();
  histShow(f[f.length-1]||null);
});

// 特定日の推移記録を削除（デモ記録の除去用）
function delHistoryDay(day){
  const h=loadHist();
  if(!h.some(x=>x.date===day)) return false;
  localStorage.setItem(HIST_KEY, JSON.stringify(h.filter(x=>x.date!==day)));
  histLocalWrite=true;                             // 読み戻しで消した記録が復活しないようにする
  showSeq++;                                       // 取得中の表示切り替えを無効化する
  if(curDate===day) curDate="";
  buildDateSelector(loadHist());                   // 消した日付を選べないようにする
  setProvLocal(day,null);                          // 資産全体の暫定の棒からも外す
  sbDeleteDay(day);
  return true;
}
// URLに ?del=YYYY-MM-DD があれば、その日の記録を確認のうえ削除する
// 例）portfolio_app.html?del=2026-07-22
(function(){
  const m=location.search.match(/[?&]del=(\d{4}-\d{2}-\d{2})/);
  if(!m) return;
  const day=m[1];
  if(loadHist().some(x=>x.date===day)){
    if(confirm(day+" の証券の評価額推移の記録を削除しますか？")){
      delHistoryDay(day);
      alert(day+" の記録を削除しました。");
    }
  }else{
    alert(day+" の記録は見つかりませんでした（すでに削除済みかもしれません）。");
  }
})();

// 初期表示は空（推移は保存済みの記録を表示）
setData([]);
renderHistory();

// ===== 日付を選んで過去のポートフォリオを表示する =====

// 推移データから日付セレクタを組み立てる（新しい日付が上）
function buildDateSelector(hist){
  const sel=document.getElementById("dateSel");
  if(!sel) return;
  HIST_BY_DATE.clear();                                     // 選択肢と対応表は常に一致させる
  if(!sbEnabled()||!hist||!hist.length){ sel.innerHTML=""; sel.hidden=true; return; }
  const opts=['<option value="">—</option>'];
  for(let i=hist.length-1;i>=0;i--){          // 新しい日付を上に出す
    const h=hist[i];
    HIST_BY_DATE.set(h.date,h);
    opts.push(`<option value="${h.date}">${h.date.replace(/-/g,"/")}${h.n?"":"（明細なし）"}</option>`);
  }
  sel.innerHTML=opts.join("");
  sel.hidden=false;
}

// その日の表示を画面に反映する
function applyDateView(date,rows,h){
  listEmptyMsg = rows.length ? LIST_EMPTY_DEFAULT
    : "この日の保有明細は記録されていません。金額は下の証券の評価額推移で確認できます";
  loadedNames=[]; LOADED.clear();   // CSV由来の状態は持ち越さない
  setData(rows);                    // RAW もここで入れ替わる
  curDate=date;
  const sel=document.getElementById("dateSel");
  if(sel) sel.value=date;
  const srcEl=document.getElementById("src");
  srcEl.textContent=date.replace(/-/g,"/")+" の記録（保存済み）";
  srcEl.style.color="#182a47";
  histShow(h);                      // 推移カードの詳細バーも同じ日付に合わせる
}

// 指定日の表示に切り替える
async function showDate(date){
  const h=HIST_BY_DATE.get(date);
  if(!h) return;
  const seq=++showSeq;
  if(!h.n){ applyDateView(date,[],h); return; }   // 明細が無い日は取りに行かない
  const rows=await sbLoadHoldings(date);
  if(seq!==showSeq) return;                        // より新しい選択が始まっている
  if(!rows){                                       // 取得失敗 → 表示を壊さず選択を戻す
    const sel=document.getElementById("dateSel");
    if(sel) sel.value=curDate;
    return;
  }
  applyDateView(date,rows,h);
}

document.getElementById("dateSel").addEventListener("change",e=>{
  if(e.target.value) showDate(e.target.value);
});

// 起動直後は手元の記録で日付セレクタを出しておく（DBの読み戻しを待たない）
buildDateSelector(loadHist());

// Supabaseから資産推移を読み戻す。localStorageは同期キャッシュ扱いで、
// 取得できたらその内容で置き換えて描画し直す。ステータス表示は supabase.js 側が更新する。
const histHydrated=(async function hydrateFromDB(){
  if(!sbEnabled()) return;          // 未設定時は supabase.js 側で「DB未設定」表示済み
  const rows=await sbLoadHistory();
  if(histLocalWrite) return;        // 取得を待つ間にCSVを読み込んだ → そちらが新しいので上書きしない
  if(!rows||!rows.length) return;   // 取得失敗、またはDBが空 → localStorageの内容を残す
  try{ localStorage.setItem(HIST_KEY,JSON.stringify(rows)); }catch{}
  renderHistory();
  buildDateSelector(rows);
  showDate(rows[rows.length-1].date);   // 最新日を表示する
})();

// ===== 資産全体の起動時表示と読み戻し =====
histNarrow.addEventListener("change",()=>renderTotal());
renderTotal();

// 月次資産をSupabaseから読み戻す。localStorageの月次資産は同期キャッシュ扱い
(async function hydrateTotalFromDB(){
  if(!sbEnabled()) return;
  const ma=await sbLoadMonthlyAssets();
  await histHydrated;                            // 暫定の棒の日付選びに推移の記録を使うため待つ
  if(ma&&ma.length&&!maLocalWrite) saveMA(ma);   // DBが空・失敗なら手元のキャッシュを残す
  await loadProvFromDB();
  if(!ma) sbStatus("error");                     // 後から終わった読み込みの「成功」で失敗表示が消えないよう、最後に出す
  renderTotal();
})();

// ===== ページのタブ（初期表示はポートフォリオ構成） =====
document.querySelectorAll("#pageTabs button").forEach(b=>{
  b.addEventListener("click",()=>{
    document.querySelectorAll("#pageTabs button").forEach(x=>x.classList.toggle("on",x===b));
    document.querySelectorAll(".tab-panel").forEach(p=>{ p.hidden = p.dataset.panel!==b.dataset.tab; });
    hideTip();                                   // 前のタブのツールチップや選択を残さない
    if(selEl) clearSel();
    if(taSel>=0) taSelect(-1);
  });
});

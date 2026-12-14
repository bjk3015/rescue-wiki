import {strFromU8,strToU8,unzipSync,zipSync} from 'fflate'

export const headers=['장비분류','모델명','부서','시리얼번호','장비상태','장비구분','제조사','제조일자','지급일자','교정주기(개월)','최근교정일자','차기교정일자'] as const
export type ExcelRow={number:number;values:string[];issues:string[]}
const xml=(value:string)=>{const doc=new DOMParser().parseFromString(value,'application/xml');if(doc.getElementsByTagName('parsererror').length)throw Error('엑셀 XML이 손상됐습니다.');return doc}
const children=(node:Element,name:string)=>Array.from(node.childNodes).filter((x):x is Element=>x.nodeType===1&&(x as Element).localName===name)
const first=(node:Element,name:string)=>children(node,name)[0]
const text=(node:Element|undefined)=>node?.textContent??''
const escape=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&apos;')
const validDate=(value:string)=>{const m=/^(\d{4})-?(\d{2})-?(\d{2})$/.exec(value);if(!m)return null;const d=new Date(Date.UTC(+m[1],+m[2]-1,+m[3]));return d.getUTCFullYear()===+m[1]&&d.getUTCMonth()===+m[2]-1&&d.getUTCDate()===+m[3]?`${m[1]}-${m[2]}-${m[3]}`:null}
function excelDate(value:string,is1904:boolean){const n=Number(value);if(!Number.isFinite(n)||n<0||n>300000)return null;const d=new Date(Date.UTC(is1904?1904:1899,is1904?0:11,is1904?1:30)+Math.floor(n)*86400000);return validDate(d.toISOString().slice(0,10))}
const col=(ref:string)=>{let n=0;for(const ch of (ref.match(/^[A-Z]+/)?.[0]??''))n=n*26+ch.charCodeAt(0)-64;return n}
function inspectZip(bytes:Uint8Array){
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let end=-1
 for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--){if(view.getUint32(i,true)===0x06054b50){end=i;break}}
 if(end<0)throw Error('올바른 .xlsx ZIP 파일이 아닙니다.')
 const count=view.getUint16(end+10,true),size=view.getUint32(end+12,true),offset=view.getUint32(end+16,true)
 if(count>200||offset+size>bytes.length)throw Error('엑셀 압축 구조가 비정상입니다.')
 let pos=offset,total=0
 for(let i=0;i<count;i++){if(pos+46>bytes.length||view.getUint32(pos,true)!==0x02014b50)throw Error('엑셀 압축 목록이 손상됐습니다.')
  const method=view.getUint16(pos+10,true),expanded=view.getUint32(pos+24,true),name=view.getUint16(pos+28,true),extra=view.getUint16(pos+30,true),comment=view.getUint16(pos+32,true)
  total+=expanded;if(![0,8].includes(method)||expanded>12*1024*1024||total>24*1024*1024)throw Error('압축 해제 크기 또는 방식이 안전 범위를 초과합니다.')
  pos+=46+name+extra+comment
 }
}
function pathFromTarget(target:string){const parts=['xl',...target.replace(/^\//,'').replace(/^xl\//,'').split('/')];const out:string[]=[];for(const p of parts){if(p==='..')out.pop();else if(p!=='.')out.push(p)}return out.join('/')}
export function parseWorkbook(bytes:Uint8Array):ExcelRow[]{
 if(bytes.byteLength>8*1024*1024)throw Error('엑셀 파일은 8MB 이하로 선택하세요.')
 inspectZip(bytes)
 const entries=unzipSync(bytes,{filter:file=>file.name==='xl/workbook.xml'||file.name==='xl/_rels/workbook.xml.rels'||file.name==='xl/styles.xml'||file.name==='xl/sharedStrings.xml'||/^xl\/worksheets\/sheet\d+\.xml$/.test(file.name)})
 const load=(p:string)=>{const data=entries[p];if(!data||data.byteLength>12*1024*1024)throw Error('엑셀 시트를 읽을 수 없습니다.');return xml(strFromU8(data))}
 const workbook=load('xl/workbook.xml'),rels=load('xl/_rels/workbook.xml.rels')
 const visible=Array.from(workbook.getElementsByTagName('*')).find(x=>x.localName==='sheet'&&x.getAttribute('state')!=='hidden'&&x.getAttribute('state')!=='veryHidden')
 if(!visible)throw Error('표시 시트를 찾을 수 없습니다.')
 const rel=Array.from(rels.getElementsByTagName('*')).find(x=>x.localName==='Relationship'&&x.getAttribute('Id')===visible.getAttribute('r:id'))
 if(!rel||rel.getAttribute('TargetMode')==='External')throw Error('시트 연결이 올바르지 않습니다.')
 const sheet=load(pathFromTarget(rel.getAttribute('Target')??'')),is1904=Array.from(workbook.getElementsByTagName('*')).some(x=>x.localName==='workbookPr'&&x.getAttribute('date1904')==='1')
 const shared=entries['xl/sharedStrings.xml']?Array.from(load('xl/sharedStrings.xml').getElementsByTagName('*')).filter(x=>x.localName==='si').map(x=>Array.from(x.getElementsByTagName('*')).filter(y=>y.localName==='t').map(y=>y.textContent??'').join('')):[]
 const styleDoc=entries['xl/styles.xml']?load('xl/styles.xml'):null
 const fmts=new Map<number,string>(styleDoc?Array.from(styleDoc.getElementsByTagName('*')).filter(x=>x.localName==='numFmt').map(x=>[Number(x.getAttribute('numFmtId')),x.getAttribute('formatCode')??'']):[])
 const xfs=styleDoc?Array.from(styleDoc.getElementsByTagName('*')).filter(x=>x.localName==='cellXfs').flatMap(x=>children(x,'xf')):[]
 const isDate=(style:number)=>{const id=Number(xfs[style]?.getAttribute('numFmtId')??0);return [14,15,16,17,22,27,30,36,50,57].includes(id)||/[dy]/i.test((fmts.get(id)??'').replace(/\[[^\]]*\]|"[^"]*"/g,''))}
 const rows=Array.from(sheet.getElementsByTagName('*')).filter(x=>x.localName==='row')
 const result:ExcelRow[]=[];let headerFound=false
 for(const row of rows){const cells=new Map<number,Element>(children(row,'c').map(c=>[col(c.getAttribute('r')??''),c]));const get=(n:number)=>{const cell=cells.get(n);if(!cell)return '';const raw=text(first(cell,'v'));const t=cell.getAttribute('t');return t==='s'?shared[Number(raw)]??'':t==='inlineStr'?text(first(cell,'is')):raw}
  const values=headers.map((_,i)=>String(get(i+4)).trim())
  if(!headerFound){if(values.every((v,i)=>v===headers[i])){headerFound=true;continue}if(Number(row.getAttribute('r'))>15)throw Error('D~O열의 12개 헤더를 찾지 못했습니다.');continue}
  if(values.every(x=>!x))continue
  if(result.length>=1000)throw Error('한 파일은 최대 1,000행입니다.')
  const issues:string[]=[]
  for(let column=4;column<=15;column++)if(column!==15&&text(first(cells.get(column)??sheet.documentElement,'f')))issues.push(`${headers[column-4]} 수식은 가져올 수 없습니다.`)
  for(const index of [7,8,10,11]){const cell=cells.get(index+4);if(!cell||!values[index])continue
   const formula=text(first(cell,'f'));if(formula){const expression=formula.replace(/"[^"]*"/g,'""'),refs=expression.match(/[A-Z]+\d+/gi)??[];if(index!==11||!/^(?:IF|EDATE)\(/i.test(expression)||!/^[A-Z0-9_(),=" +<>-]*$/i.test(expression)||refs.some(ref=>!['M'+row.getAttribute('r'),'N'+row.getAttribute('r')].includes(ref.toUpperCase())))issues.push('허용되지 않은 날짜 수식입니다.');if(!text(first(cell,'v')))issues.push('수식 결과 캐시가 없습니다.')}
   const v=values[index];const date=validDate(v)||((cell.getAttribute('t')!=='s'&&isDate(Number(cell.getAttribute('s')??0)))?excelDate(v,is1904):null)
   if(!date)issues.push(`${headers[index]} 날짜를 확인하세요.`);else values[index]=date
  }
  const months=Number(values[9]);if(!Number.isInteger(months)||months<1||months>240)issues.push('교정주기(개월)를 확인하세요.')
  if(!values[1]||!values[2]||!values[3]||!values[6])issues.push('모델·부서·시리얼·제조사 필수값을 확인하세요.')
  if(cells.get(7)?.getAttribute('t')==='n')issues.push('숫자 셀의 시리얼 선행 0은 복원할 수 없습니다. 원본을 확인하세요.')
  const formula=text(first(cells.get(15)??sheet.documentElement,'f'))
  if(formula&&values[10]&&values[11]&&Number.isInteger(months)){const [y,m,d]=values[10].split('-').map(Number);const expected=new Date(Date.UTC(y,m-1+months,Math.min(d,28))).toISOString().slice(0,7);if(!values[11].startsWith(expected))issues.push('수식의 저장된 차기일과 교정주기를 대조하세요.')}
  result.push({number:Number(row.getAttribute('r'))||result.length+2,values,issues})
 }
 if(!headerFound)throw Error('D~O열의 12개 헤더가 일치하지 않습니다.')
 return result
}

export function makeWorkbook(rows:string[][]):Uint8Array{
 const cell=(value:string,ref:string)=>`<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escape(value)}</t></is></c>`
 const sheet=[Array.from(headers),...rows].map((row,i)=>`<row r="${i+1}">${row.map((value,j)=>cell(String(value??''),`${String.fromCharCode(68+j)}${i+1}`)).join('')}</row>`).join('')
 const files:{[name:string]:Uint8Array}={
  '[Content_Types].xml':strToU8('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'),
  '_rels/.rels':strToU8('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'),
  'xl/workbook.xml':strToU8('<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="측정장비 관리대장" sheetId="1" r:id="rId1"/></sheets></workbook>'),
  'xl/_rels/workbook.xml.rels':strToU8('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'),
  'xl/worksheets/sheet1.xml':strToU8(`<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheet}</sheetData></worksheet>`),
 }
 return zipSync(files,{level:6})
}

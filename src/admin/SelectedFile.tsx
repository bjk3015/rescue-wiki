import {useId,useRef} from 'react'

export function SelectedFile({label,kind,value,onChange,accept,disabled=false,required=false}:{label:string;kind:'photo'|'pdf'|'excel';value:File|null|undefined;onChange:(file:File|null)=>void;accept:string;disabled?:boolean;required?:boolean}){
 const id=useId(),input=useRef<HTMLInputElement>(null)
 const hint=kind==='photo'?'사진을 선택해 주세요':kind==='pdf'?'문서를 선택해 주세요':'엑셀 파일을 선택해 주세요'
 return <div className="selected-file"><span>{label}</span><div className="selected-file-control"><span className="selected-file-name" role="status">{value?.name??hint}</span><input ref={input} id={id} type="file" accept={accept} disabled={disabled} required={required&&!value} aria-label={label} onChange={e=>{onChange(e.target.files?.[0]??null);e.target.value=''}}/><button type="button" className="button button-quiet" disabled={disabled} onClick={()=>input.current?.click()}>찾아보기</button>{value&&<button type="button" className="button button-quiet" disabled={disabled} onClick={()=>{if(input.current)input.current.value='';onChange(null)}} aria-label={`${label} 선택 취소`}>선택 취소</button>}</div></div>
}

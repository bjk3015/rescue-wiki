import {SelectedFile} from './SelectedFile'
import { preparePhoto } from './prepare-photo'
import { useEffect, useState } from 'react'
import type { UploadKind } from '../../shared/content-document'

export function FileInput({ kind, onUpload, disabled = false }: {
  kind: UploadKind; onUpload: (file: File) => Promise<void>; disabled?: boolean
}) {
  const [file, setFile] = useState<File>()
  const [preparedPhoto,setPreparedPhoto] = useState<File>()
  const [preview, setPreview] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const pdf = kind === 'uploaded_pdf'
  useEffect(() => {
    if (!preparedPhoto) return
    const url = URL.createObjectURL(preparedPhoto)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [preparedPhoto])
  async function upload() {
    if (!file) return
    const maxMiB = 25
    if (file.size > maxMiB * 1024 ** 2) {
      setMessage(`파일은 ${maxMiB} MiB까지 등록할 수 있습니다.`)
      return
    }
    setBusy(true)
    setMessage(pdf ? '업로드 중…' : '사진 확인 및 변환 중…')
    try {
      const prepared = pdf ? file : preparedPhoto ?? await preparePhoto(file, kind === 'cover' ? 'cover' : 'inline_image')
      if (!pdf) setPreparedPhoto(prepared)
      setMessage('업로드 중…')
      await onUpload(prepared)
      setFile(undefined)
      setPreparedPhoto(undefined)
      setPreview('')
      setMessage('파일 업로드 완료. 연결을 저장하려면 편집 화면에서 저장하세요.')
    } catch (error) {
      setMessage((error as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const label = pdf ? 'PDF 파일' : kind === 'cover' ? '대표사진 파일' : '본문 사진 파일'
  return <div className="content-file-input">
    <SelectedFile label={label} kind={pdf?'pdf':'photo'} value={file} accept={pdf ? '.pdf,application/pdf' : 'image/*,.heic,.heif'} disabled={disabled||busy} onChange={selected=>{setFile(selected??undefined);setPreparedPhoto(undefined);setPreview('');setMessage('')}}/>
    {file && <><p className="muted">{file.name}</p>
      {preview && <img src={preview} alt="업로드 전 미리보기" />}
      <button className="button button-quiet" type="button" disabled={disabled || busy} onClick={() => void upload()}>
        {busy ? '업로드 중…' : '파일 업로드'}
      </button>
    </>}
    {message && <p role="status">{message}</p>}
  </div>
}

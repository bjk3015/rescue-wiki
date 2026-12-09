import { useEffect, useRef } from 'react'

export function useUnsavedWarning(warn: boolean) {
  const allowNavigation = useRef(false)
  useEffect(() => {
    if (!warn) return
    function beforeUnload(event: BeforeUnloadEvent) {
      if (allowNavigation.current) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', beforeUnload)
    return () => window.removeEventListener('beforeunload', beforeUnload)
  }, [warn])
  return allowNavigation
}

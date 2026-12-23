import { useEffect, useRef } from 'react'

interface Props {
  message: string
  confirmLabel: string
  closeLabel?: string
  onConfirm(): void
  onClose(): void
}

export function ConfirmDialog({
  message,
  confirmLabel,
  closeLabel = 'やめる',
  onConfirm,
  onClose,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])

  return (
    <dialog
      ref={ref}
      aria-label={message}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
    >
      <p>{message}</p>
      <div className="dialog-actions">
        <button type="button" onClick={onClose}>
          {closeLabel}
        </button>
        <button type="button" className="danger" onClick={onConfirm}>
          {confirmLabel}
        </button>
      </div>
    </dialog>
  )
}

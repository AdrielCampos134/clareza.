"use client";

import { LockKeyhole } from "lucide-react";
import { useEffect, useRef, type FormEvent } from "react";

export function DocumentPassword({ fileName, incorrect, onAnswer }: {
  fileName: string;
  incorrect: boolean;
  onAnswer: (password: string | null) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const modal = dialog.current;
    modal?.showModal();
    return () => modal?.close();
  }, []);

  function openFile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const field = input.current;
    if (!field?.value) return;
    const password = field.value;
    field.value = "";
    onAnswer(password);
  }

  function cancel() {
    if (input.current) input.current.value = "";
    onAnswer(null);
  }

  return <dialog className="document-dialog panel" ref={dialog} aria-labelledby="document-password-title"
    aria-describedby="document-password-help" onCancel={event => { event.preventDefault(); cancel(); }}>
    <div className="section-head">
      <span className="small-icon"><LockKeyhole size={20} aria-hidden /></span>
      <div><h2 id="document-password-title">Senha do documento</h2><p className="document-name">{fileName}</p></div>
    </div>
    <p id="document-password-help">A senha só é usada para abrir este arquivo no navegador.</p>
    <form className="document-form" onSubmit={openFile} autoComplete="off">
      <label htmlFor="document-password">Senha de abertura</label>
      <div className="password-field">
        <input ref={input} id="document-password" type="password" required autoFocus
          autoComplete="off" aria-invalid={incorrect} aria-describedby={incorrect ? "document-password-error" : undefined} />
      </div>
      {incorrect && <p className="error" id="document-password-error" role="alert">Senha incorreta. Tente novamente.</p>}
      <div className="document-actions">
        <button type="button" className="button secondary" onClick={cancel}>Cancelar</button>
        <button type="submit" className="button primary">Abrir arquivo</button>
      </div>
    </form>
  </dialog>;
}

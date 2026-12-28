"use client";

import { ArrowRight, Eye, EyeOff, FileText, LockKeyhole, ShieldAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Brand } from "./brand";

export function Login({ configured }: { configured: boolean }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function enter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/session", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.error ?? "Não foi possível entrar. Tente novamente.");
      }
      setPassword("");
      router.refresh();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Não foi possível entrar.");
      setBusy(false);
    }
  }

  return <main className="login-shell">
    <div className="login-left">
      <Brand />
      <div className="login-content">
        <span className="small-icon"><LockKeyhole size={20} aria-hidden /></span>
        <h1>Área privada</h1>
        <p>Entre com a senha de acesso para analisar seus extratos fictícios.</p>
        <form onSubmit={enter} className="login-form">
          <label htmlFor="password">Senha de acesso</label>
          <div className="password-field">
            <input id="password" type={visible ? "text" : "password"} autoComplete="current-password"
              placeholder="Digite a senha" value={password} onChange={event => setPassword(event.target.value)} required maxLength={512} />
            <button type="button" className="icon-button" onClick={() => setVisible(value => !value)}
              aria-label={visible ? "Ocultar senha" : "Mostrar senha"}>{visible ? <EyeOff size={19} /> : <Eye size={19} />}</button>
          </div>
          {error && <p className="error" role="alert">{error}</p>}
          {!configured && <p className="error" role="status">O acesso ainda precisa ser configurado no servidor.</p>}
          <button type="submit" className="button primary" disabled={busy || !configured}>
            {busy ? "Entrando…" : "Entrar"} <ArrowRight size={17} aria-hidden />
          </button>
        </form>
        <div className="login-warning"><ShieldAlert size={18} aria-hidden /><span>Versão experimental. Use apenas documentos fictícios, sem dados pessoais ou confidenciais.</span></div>
      </div>
    </div>
    <div className="login-right hero-pattern">
      <div className="login-message">
        <span className="hero-chip"><FileText size={16} aria-hidden /> Análise de extratos</span>
        <h2>Entenda para onde<br />vai seu dinheiro<span>.</span></h2>
        <p>Reúna seus extratos para ver despesas por categoria, padrões de consumo e sugestões baseadas nas suas movimentações.</p>
      </div>
    </div>
  </main>;
}

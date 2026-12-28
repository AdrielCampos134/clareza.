"use client";

import {
  ArrowRight, ArrowUpRight, BarChart3, CircleHelp, FileSearch, FileText, FolderOpen, LayoutGrid, LockKeyhole,
  LogOut, ShieldAlert, Sparkles, UploadCloud, X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type DragEvent } from "react";
import type { ExtractedBatch } from "@/lib/contracts";
import { extractFiles, fileFormat, type RequestDocumentPassword } from "@/lib/extract";
import { FORMATS, LIMITS, fileLimits, type Batch } from "@/lib/limits";
import { threeMonthExample } from "@/lib/sample";
import { Brand } from "./brand";
import { DocumentPassword } from "./document-password";
import { FinancialReport, type ReportData } from "./report";

type Work = { job: string; batches: Batch[]; results: ExtractedBatch[]; duplicates: string[] };

class RequestFailure extends Error {
  constructor(message: string, public code: string, public wait: number) { super(message); }
}

async function ask<T>(body: unknown, setStatus: (message: string) => void, stage: string): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    setStatus(stage);
    const response = await fetch("/api/analyze", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      signal: AbortSignal.timeout(95_000),
    });
    const data = await response.json().catch(() => null);
    if (response.ok && data) return data as T;
    const code = data?.code ?? "connection";
    const retry = Number(response.headers.get("Retry-After")) || 0;
    const canRetry = code === "gemini_output" ? attempt === 0 :
      attempt < 2 && ["rate", "gemini_quota", "gemini_unavailable", "gemini_timeout"].includes(code);
    if (canRetry && retry > 0 && retry <= 60) {
      const delay = Math.max(retry, 2 ** attempt) + 1;
      setStatus("Aguardando nova tentativa em " + delay + " s…");
      await new Promise(resolve => setTimeout(resolve, delay * 1_000));
      continue;
    }
    throw new RequestFailure(data?.error ?? "O servidor não respondeu como esperado. Tente novamente.", code, retry);
  }
}

const steps = [
  { icon: FolderOpen, title: "Leitura no navegador", text: "O navegador extrai as linhas e pede a senha dos arquivos protegidos." },
  { icon: FileSearch, title: "Identificação e categorias", text: "O Gemini interpreta os lançamentos e organiza as despesas." },
  { icon: BarChart3, title: "Relatório consolidado", text: "Veja os totais, padrões e sugestões para rever gastos." },
];

export function Dashboard() {
  const router = useRouter();
  const picker = useRef<HTMLInputElement>(null);
  const work = useRef<Work | null>(null);
  const passwordAnswer = useRef<((password: string | null) => void) | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [confirmed, setConfirmed] = useState(false);
  const [active, setActive] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [status, setStatus] = useState("");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [expired, setExpired] = useState(false);
  const [report, setReport] = useState<ReportData | null>(null);
  const [showReport, setShowReport] = useState(false);
  const [passwordPrompt, setPasswordPrompt] = useState<{ fileName: string; incorrect: boolean } | null>(null);

  useEffect(() => () => {
    passwordAnswer.current?.(null);
    passwordAnswer.current = null;
  }, []);

  const requestPassword: RequestDocumentPassword = (fileName, incorrect) => new Promise(resolve => {
    passwordAnswer.current = resolve;
    setPasswordPrompt({ fileName, incorrect });
  });

  function answerPassword(password: string | null) {
    const answer = passwordAnswer.current;
    passwordAnswer.current = null;
    setPasswordPrompt(null);
    answer?.(password);
  }

  function addFiles(newFiles: File[]) {
    if (active || !newFiles.length) return;
    setError("");
    const next = [...files, ...newFiles];
    if (next.some(file => !fileFormat(file.name) || !file.size)) {
      setError("Selecione arquivos PDF, CSV, OFX ou XLSX que contenham dados.");
      return;
    }
    if (next.length > LIMITS.files || next.some(file => file.size > LIMITS.fileBytes) ||
        next.reduce((total, file) => total + file.size, 0) > LIMITS.totalBytes) {
      setError(fileLimits);
      return;
    }
    work.current = null;
    setProgress(0);
    setFiles(next);
  }

  function drop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    addFiles(Array.from(event.dataTransfer.files));
  }

  function remove(index: number) {
    work.current = null;
    setProgress(0);
    setError("");
    setFiles(list => list.filter((_, position) => index !== position));
  }

  function currentView(result: boolean) {
    setShowReport(result);
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  async function analyze() {
    if (!files.length || !confirmed || active) return;
    setActive(true);
    setError("");
    try {
      if (!work.current) {
        const { batches, duplicates } = await extractFiles(files, name => setStatus("Lendo " + name + "…"), requestPassword);
        work.current = { job: crypto.randomUUID(), batches, results: [], duplicates };
      }
      const { batches, job, results, duplicates } = work.current;
      for (let index = results.length; index < batches.length; index++) {
        const result = await ask<ExtractedBatch>({
          action: "extract", job, index, total: batches.length, batch: batches[index],
        }, setStatus, "Interpretando lote " + (index + 1) + " de " + batches.length + " com Gemini…");
        results.push(result);
        setProgress(Math.round(results.length / (batches.length + 1) * 100));
      }
      const signedResults = results.map(({ result, proof }) => ({ result, proof }));
      const data = await ask<Pick<ReportData, "summary" | "report">>(
        { action: "report", job, results: signedResults }, setStatus, "Gerando o relatório consolidado…",
      );
      const transactions = results.flatMap(({ result, evidence }) => result.transactions.map((record, index) => ({
        ...record, evidence: evidence[index],
      })));
      setReport({ ...data, transactions, duplicates, fileNames: files.map(file => file.name) });
      setProgress(100);
      work.current = null;
      currentView(true);
    } catch (problem) {
      if (problem instanceof RequestFailure && problem.code === "session") setExpired(true);
      if (problem instanceof RequestFailure && ["batches", "empty", "session"].includes(problem.code)) {
        work.current = null;
        setProgress(0);
      }
      const message = problem instanceof Error && problem.name !== "TimeoutError"
        ? problem.message : "A conexão demorou. Retome a análise para tentar novamente.";
      setError(message);
    } finally {
      setActive(false);
      setStatus("");
    }
  }

  async function logout() {
    try {
      const response = await fetch("/api/session", { method: "DELETE" });
      if (!response.ok) throw new Error();
      setFiles([]);
      setReport(null);
      work.current = null;
      router.refresh();
    } catch {
      setError("Não foi possível encerrar a sessão. Tente novamente.");
      if (showReport) currentView(false);
    }
  }

  return <div className="app-shell">
    {passwordPrompt && <DocumentPassword {...passwordPrompt} onAnswer={answerPassword} />}
    <aside className="sidebar">
      <Brand />
      <nav aria-label="Navegação principal">
        <button className={!showReport ? "nav-item selected" : "nav-item"} aria-current={!showReport ? "page" : undefined}
          onClick={() => currentView(false)}><LayoutGrid size={18} aria-hidden /> Nova análise</button>
        <button disabled={!report} className={showReport ? "nav-item selected" : "nav-item"} aria-current={showReport ? "page" : undefined}
          onClick={() => currentView(true)}><BarChart3 size={18} aria-hidden /> Relatório</button>
      </nav>
      <button className="nav-item logout" disabled={active} onClick={logout}><LogOut size={18} aria-hidden /> Sair</button>
    </aside>
    <div className="workspace">
      <header className="topbar">
        <span>{showReport ? "Relatório" : "Análise de extratos"}</span>
        <span className="private"><LockKeyhole size={14} aria-hidden /> Área privada</span>
      </header>
      <main className="content">
        {showReport && report ? <FinancialReport data={report} onBack={() => currentView(false)} /> : <>
          <div className="hero hero-pattern">
            <div className="hero-content">
              <span className="hero-chip"><Sparkles size={15} aria-hidden /> Análise com Gemini</span>
              <h1>Entenda seus gastos<span>.</span></h1>
              <p>Reúna seus extratos, veja para onde vai o dinheiro e descubra quais despesas vale a pena revisar.</p>
            </div>
          </div>
          <div className="notice" role="note"><ShieldAlert size={20} aria-hidden />
            <p><strong>Use somente documentos fictícios.</strong> Esta versão experimental envia os dados necessários à API gratuita do Gemini. Dados pessoais, financeiros reais ou confidenciais devem ficar fora do teste.</p>
          </div>
          <div className="analysis-grid">
            <section className="panel upload-panel" aria-labelledby="upload-title">
              <div className="section-head"><span className="small-icon"><FileText size={20} aria-hidden /></span>
                <div><h2 id="upload-title">Adicionar extratos</h2><p>Selecione até 8 arquivos para uma única análise.</p></div>
              </div>
              <input ref={picker} type="file" accept=".pdf,.csv,.ofx,.xlsx" multiple className="sr-only" tabIndex={-1}
                aria-label="Selecionar extratos" disabled={active} onChange={event => {
                  addFiles(Array.from(event.target.files ?? []));
                  event.target.value = "";
                }} />
              <div onDragOver={event => { event.preventDefault(); if (!active) setDragging(true); }}
                onDragLeave={event => { if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false); }}
                onDrop={drop} className={dragging ? "drop-zone dragging" : "drop-zone"}>
                <span className="upload-icon"><UploadCloud size={24} aria-hidden /></span>
                <button type="button" className="button secondary" disabled={active} onClick={() => picker.current?.click()}>Selecionar arquivos</button>
                <p>ou arraste e solte aqui</p>
                <div className="format-list">{FORMATS.map(format => <span key={format}>{format}</span>)}</div>
              </div>
              <div className="upload-meta"><span>{LIMITS.fileMiB} MB por arquivo · {LIMITS.totalMiB} MB no total</span>
                <button type="button" className="text-button" disabled={active} onClick={() => addFiles([new File([threeMonthExample().csv], "extrato-ficticio-3-meses.csv", { type: "text/csv" })])}>
                  Usar exemplo de 3 meses <ArrowUpRight size={14} aria-hidden /></button>
              </div>
              {files.length > 0 && <ul className="file-list">{files.map((file, index) => <li key={file.name + index}>
                <FileText size={17} aria-hidden /><span className="file-name" title={file.name}>{file.name}</span>
                <small>{file.size < 1024 * 1024 ? Math.max(1, Math.round(file.size / 1024)) + " KB" : (file.size / 1024 / 1024).toFixed(1) + " MB"}</small>
                <button type="button" className="icon-button" disabled={active} onClick={() => remove(index)} aria-label={"Remover " + file.name}><X size={17} /></button>
              </li>)}</ul>}
              <label className="confirm"><input type="checkbox" checked={confirmed} disabled={active}
                onChange={event => setConfirmed(event.target.checked)} /> Confirmo que os documentos são fictícios.</label>
              {error && <p className="error" role="alert">{error} {expired && <a href="/">Entrar novamente</a>}</p>}
              {active && <div className="progress" role="status"><progress value={progress} max={100} /><span>{status}</span></div>}
              <button type="button" className="button primary analyze-button" disabled={!files.length || !confirmed || active || expired} onClick={analyze}>
                <Sparkles size={17} aria-hidden /> {active ? "Analisando…" : work.current ? "Retomar análise" : "Analisar extratos"} <ArrowRight size={17} aria-hidden />
              </button>
            </section>
            <aside className="panel help-panel" aria-labelledby="help-title">
              <div className="section-head"><span className="small-icon"><CircleHelp size={20} aria-hidden /></span><h2 id="help-title">Como funciona</h2></div>
              <ol className="steps">{steps.map(({ icon: Icon, title, text }) => <li key={title}>
                <span className="step-icon"><Icon size={18} aria-hidden /></span><div><h3>{title}</h3><p>{text}</p></div>
              </li>)}</ol>
              <div className="local-note"><LockKeyhole size={16} aria-hidden /><p>Os arquivos originais ficam no navegador. A Clareza não mantém cópias dos extratos.</p></div>
            </aside>
          </div>
        </>}
      </main>
    </div>
  </div>;
}

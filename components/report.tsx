"use client";

import { ArrowDownLeft, ArrowLeft, ArrowUpRight, ChevronLeft, ChevronRight, Printer, Search, Sparkles, Wallet } from "lucide-react";
import { flushSync } from "react-dom";
import { useEffect, useMemo, useState } from "react";
import { CATEGORIES, type Report, type Transaction } from "@/lib/contracts";
import { money, type FinancialSummary } from "@/lib/finance";

export type ReportData = {
  summary: FinancialSummary;
  report: Report;
  transactions: Transaction[];
  duplicates: string[];
  fileNames: string[];
};

const priority = { alta: "Alta", media: "Média", baixa: "Baixa" };
const direction = { entrada: "Entrada", saida: "Despesa", transferencia: "Transferência" };
const rowsPerPage = 50;
const dateLabel = (date: string) => date.split("-").reverse().join("/");
const numberLabel = new Intl.NumberFormat("pt-BR");

function InsightList({ title, items, facts }: {
  title: string;
  items: (Report["padroes"][number] & { prioridade?: keyof typeof priority })[];
  facts: Map<string, FinancialSummary["facts"][number]>;
}) {
  if (!items.length) return null;
  return <section className="insight-section">
    <h3>{title}</h3>
    <ul className="insight-list">{items.map((item, index) => <li key={index}>
      <div className="insight-title"><h4>{item.titulo}</h4>
        {item.prioridade && <span className="priority">Prioridade {priority[item.prioridade].toLowerCase()}</span>}
      </div>
      <p>{item.detalhe}</p>
      <ul className="references">{[...new Set(item.referencias)].map(id => {
        const fact = facts.get(id);
        return fact ? <li key={id}>{fact.label} · {money(fact.cents, fact.currency)}</li> : null;
      })}</ul>
    </li>)}</ul>
  </section>;
}

export function FinancialReport({ data, onBack }: { data: ReportData; onBack: () => void }) {
  const { summary, report } = data;
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [printing, setPrinting] = useState(false);
  const facts = useMemo(() => new Map(summary.facts.map(fact => [fact.id, fact])), [summary.facts]);
  const sorted = useMemo(() => [...data.transactions].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "")), [data.transactions]);
  const search = query.trim().toLocaleLowerCase("pt-BR");
  const filtered = useMemo(() => sorted.filter(item => [
    item.merchant, item.evidence, CATEGORIES[item.category], item.currency, direction[item.direction], item.date,
  ].join(" ").toLocaleLowerCase("pt-BR").includes(search)), [sorted, search]);
  const pages = Math.max(1, Math.ceil(filtered.length / rowsPerPage));
  const visible = printing ? sorted : filtered.slice(page * rowsPerPage, (page + 1) * rowsPerPage);
  const { firstDate, lastDate, months } = summary.coverage;

  useEffect(() => {
    const beforePrint = () => flushSync(() => setPrinting(true));
    const afterPrint = () => setPrinting(false);
    window.addEventListener("beforeprint", beforePrint);
    window.addEventListener("afterprint", afterPrint);
    return () => {
      window.removeEventListener("beforeprint", beforePrint);
      window.removeEventListener("afterprint", afterPrint);
    };
  }, []);

  return <article className="report">
    <div className="report-toolbar">
      <button type="button" className="text-button" onClick={onBack}><ArrowLeft size={17} aria-hidden /> Voltar à análise</button>
      <button type="button" className="button secondary" onClick={() => window.print()}><Printer size={16} aria-hidden /> Imprimir relatório</button>
    </div>
    <div className="hero hero-pattern report-hero">
      <div className="hero-content">
        <span className="hero-chip"><Sparkles size={15} aria-hidden /> Análise com Gemini</span>
        <h1>Relatório financeiro<span>.</span></h1>
        <p>{summary.documents} {summary.documents === 1 ? "documento" : "documentos"} · {numberLabel.format(summary.transactionCount)} {summary.transactionCount === 1 ? "transação" : "transações"} · Dados fictícios</p>
        {firstDate && lastDate && <p className="report-period">{dateLabel(firstDate)} a {dateLabel(lastDate)} · {months} {months === 1 ? "mês com lançamentos" : "meses com lançamentos"}</p>}
      </div>
    </div>
    {(summary.ambiguous > 0 || summary.undated > 0 || summary.possibleDuplicates > 0 || data.duplicates.length > 0) &&
      <div className="notice report-notice" role="note">
        <div><strong>Pontos de conferência</strong>
          <ul>
            {summary.ambiguous > 0 && <li>{summary.ambiguous} linhas com informações ambíguas. Confira a interpretação na origem.</li>}
            {summary.undated > 0 && <li>{summary.undated} transações sem data confirmada aparecem no total do período.</li>}
            {summary.possibleDuplicates > 0 && <li>{summary.possibleDuplicates} coincidências em arquivos diferentes foram mantidas. Confira se correspondem a transações distintas.</li>}
            {data.duplicates.length > 0 && <li>Cópias idênticas ignoradas: {data.duplicates.join(", ")}.</li>}
          </ul>
        </div>
      </div>}
    {summary.groups.some(group => group.cuts.length > 0) && <section className="panel report-panel">
      <div className="section-head report-heading">
        <span className="small-icon"><ArrowDownLeft size={20} aria-hidden /></span>
        <div><h2>Plano de cortes</h2><p>Prioridades para reduzir gastos discricionários.</p></div>
      </div>
      {summary.groups.filter(group => group.cuts.length > 0).map(group => <section className="cut-group" key={group.currency}>
        <div className="cut-total">
          <span>Economia bruta simulada no período · {group.currency}</span>
          <strong>{money(group.savingsCents, group.currency)}</strong>
        </div>
        <ul className="cut-grid">{group.cuts.map(cut => <li key={cut.id} className="cut-card">
          <div className="insight-title"><h3>{cut.label}</h3><span className="cut-percent">Reduzir {cut.percent}%</span></div>
          <dl>
            <div><dt>Gasto no período</dt><dd>{money(cut.period.baselineCents, group.currency)}</dd></div>
            <div><dt>Economia no período</dt><dd>{money(cut.period.savingsCents, group.currency)}</dd></div>
            {cut.monthly && <div><dt>Teto mensal sugerido</dt><dd>{money(cut.monthly.limitCents, group.currency)}</dd></div>}
          </dl>
          {cut.merchants.length > 0 && <ul className="references">{cut.merchants.map(merchant =>
            <li key={merchant.id}>{merchant.label} · {money(merchant.cents, group.currency)} · {merchant.count} {merchant.count === 1 ? "lançamento" : "lançamentos"}</li>,
          )}</ul>}
        </li>)}</ul>
      </section>)}
      <p className="report-note">As metas são cenários brutos antes dos gastos de substituição. O teto mensal usa os meses com lançamentos, que podem estar incompletos.</p>
    </section>}
    {summary.groups.map(group => <section className="panel report-panel" key={group.currency}>
      <div className="section-head report-heading"><span className="small-icon"><Wallet size={20} aria-hidden /></span>
        <div><h2>Movimentações em {group.currency}</h2><p>{group.contagem} lançamentos.</p></div>
      </div>
      <div className="totals">
        <div><span><ArrowDownLeft size={16} aria-hidden /> Entradas</span><strong>{money(group.entradas, group.currency)}</strong></div>
        <div><span><ArrowUpRight size={16} aria-hidden /> Despesas</span><strong>{money(group.despesas, group.currency)}</strong></div>
        <div><span><Wallet size={16} aria-hidden /> Resultado do período</span><strong>{money(group.saldo, group.currency)}</strong></div>
      </div>
      {group.transferencias > 0 && <p className="report-note">Transferências próprias fora do resultado · {money(group.transferencias, group.currency)} movimentados.</p>}
      <div className="detail-grid">
        {group.categories.length > 0 && <div>
          <h3>Despesas por categoria</h3>
          <ul className="category-list">{group.categories.map(item => <li key={item.id}>
            <div><span>{item.label}</span><strong>{money(item.cents, group.currency)}</strong></div>
            <meter aria-label={item.label} min={0} max={group.despesas} value={item.cents} />
          </li>)}</ul>
        </div>}
        {group.months.length > 0 && <div>
          <h3>Evolução mensal</h3>
          <div className="table-wrap"><table>
            <thead><tr><th>Mês</th><th>Entradas</th><th>Despesas</th><th>Resultado</th></tr></thead>
            <tbody>{group.months.map(month => <tr key={month.period}>
              <td>{month.period.slice(5)}/{month.period.slice(0, 4)}</td>
              <td>{money(month.entradas, group.currency)}</td><td>{money(month.despesas, group.currency)}</td>
              <td>{money(month.saldo, group.currency)}</td>
            </tr>)}</tbody>
          </table></div>
        </div>}
      </div>
    </section>)}
    <section className="panel report-panel">
      <div className="section-head report-heading"><span className="small-icon"><Sparkles size={20} aria-hidden /></span>
        <div><h2>Análise dos gastos</h2><p>Interpretação do Gemini com base nas movimentações consolidadas.</p></div>
      </div>
      <p className="overview">{report.panorama}</p>
      <InsightList title="Padrões de consumo" items={report.padroes} facts={facts} />
      <InsightList title="O que cortar primeiro" items={report.gastosRevisaveis} facts={facts} />
      <InsightList title="Como colocar os cortes em prática" items={report.recomendacoes} facts={facts} />
      {report.limitacoes.length > 0 && <section className="insight-section"><h3>Limites da análise</h3>
        <ul className="limitations">{report.limitacoes.map((item, index) => <li key={index}>{item}</li>)}</ul>
      </section>}
    </section>
    <section className="panel report-panel transactions">
      <div className="report-toolbar"><h2>Transações identificadas</h2>
        <label className="search"><Search size={17} aria-hidden /><input type="search" placeholder="Buscar transações"
          aria-label="Buscar transações" value={query} onChange={event => { setQuery(event.target.value); setPage(0); }} /></label>
      </div>
      <div className="table-wrap transaction-table" tabIndex={0} aria-label="Lista de transações">
        <table><thead><tr><th>Data</th><th>Estabelecimento e origem</th><th>Categoria</th><th>Tipo</th><th>Valor</th></tr></thead>
          <tbody>{visible.map(item => <tr key={item.document + "-" + item.scope + "-" + item.line}>
            <td>{item.date ? dateLabel(item.date) : "Sem data"}</td>
            <td><details><summary>{item.merchant}</summary><span>{data.fileNames[item.document]} · {item.scope + 1}/{item.line}</span><p>{item.evidence}</p></details></td>
            <td>{CATEGORIES[item.category]}</td><td>{direction[item.direction]}</td>
            <td>{item.direction === "saida" ? "−" : ""}{money(item.amountCents, item.currency)}</td>
          </tr>)}</tbody>
        </table>
        {!visible.length && <p className="report-note">Nenhuma transação corresponde à busca.</p>}
      </div>
      {pages > 1 && <nav className="table-pagination" aria-label="Páginas de transações">
        <span>Página {page + 1} de {pages} · {numberLabel.format(filtered.length)} transações</span>
        <div>
          <button className="button secondary" type="button" disabled={page === 0} onClick={() => setPage(page - 1)}><ChevronLeft size={16} aria-hidden /> Anterior</button>
          <button className="button secondary" type="button" disabled={page + 1 === pages} onClick={() => setPage(page + 1)}>Próxima <ChevronRight size={16} aria-hidden /></button>
        </div>
      </nav>}
    </section>
  </article>;
}

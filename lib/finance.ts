import { CATEGORIES, type Currency, type TransactionRecord } from "./contracts";

const label = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
export function money(amountCents: number, currency: Currency) {
  return (currency === "BRL" ? label : new Intl.NumberFormat("pt-BR", { style: "currency", currency }))
    .format(amountCents / 100);
}

function totals() {
  return { entradas: 0, despesas: 0, transferencias: 0, saldo: 0, contagem: 0 };
}

type Totals = ReturnType<typeof totals>;
type Spending = { cents: number; datedCents: number; count: number; months: Set<string> };
type Fact = { id: string; label: string; currency: Currency; cents: number; count: number };
type Category = keyof typeof CATEGORIES;

const cutTargets = {
  delivery: 70,
  alimentacao: 50,
  assinaturas: 50,
  lazer: 40,
  compras: 30,
} as const;

function accumulate(target: Totals, transaction: TransactionRecord) {
  target.contagem++;
  if (transaction.direction === "entrada") target.entradas += transaction.amountCents;
  else if (transaction.direction === "saida") target.despesas += transaction.amountCents;
  else target.transferencias += transaction.amountCents;
  target.saldo = target.entradas - target.despesas;
}

function spend<Key extends string>(map: Map<Key, Spending>, key: Key, transaction: TransactionRecord) {
  const bucket = map.get(key) ?? { cents: 0, datedCents: 0, count: 0, months: new Set<string>() };
  bucket.cents += transaction.amountCents;
  bucket.count++;
  if (transaction.date) {
    bucket.datedCents += transaction.amountCents;
    bucket.months.add(transaction.date.slice(0, 7));
  }
  map.set(key, bucket);
}

function reduction(baselineCents: number, percent: number) {
  const savingsCents = Math.floor(baselineCents * percent / 100);
  return { baselineCents, limitCents: baselineCents - savingsCents, savingsCents };
}

export function consolidate(transactions: TransactionRecord[], ambiguous: number, documents: number) {
  const currencies = [...new Set(transactions.map(transaction => transaction.currency))].sort();
  const duplicates = new Map<string, Set<number>>();
  const facts: Fact[] = [];
  let undated = 0;
  let firstDate: string | null = null;
  let lastDate: string | null = null;
  const coveredMonths = new Set<string>();
  for (const transaction of transactions) {
    if (!transaction.date) {
      undated++;
      continue;
    }
    if (!firstDate || transaction.date < firstDate) firstDate = transaction.date;
    if (!lastDate || transaction.date > lastDate) lastDate = transaction.date;
    coveredMonths.add(transaction.date.slice(0, 7));
    const key = JSON.stringify([transaction.currency, transaction.direction, transaction.date,
      transaction.amountCents, transaction.merchant.toLocaleLowerCase("pt-BR")]);
    const sources = duplicates.get(key) ?? new Set<number>();
    sources.add(transaction.document);
    duplicates.set(key, sources);
  }

  const groups = currencies.map(currency => {
    const summary = totals();
    const months = new Map<string, Totals>();
    const categories = new Map<Category, Spending>();
    const merchants = new Map<string, Spending>();
    const merchantNames = new Map<string, string>();
    const merchantsByCategory = new Map<Category, Map<string, Spending>>();
    for (const transaction of transactions) {
      if (transaction.currency !== currency) continue;
      accumulate(summary, transaction);
      if (transaction.date) {
        const month = transaction.date.slice(0, 7);
        const bucket = months.get(month) ?? totals();
        accumulate(bucket, transaction);
        months.set(month, bucket);
      }
      if (transaction.direction === "saida") {
        spend(categories, transaction.category, transaction);
        const key = transaction.merchant.toLocaleLowerCase("pt-BR").normalize("NFC");
        spend(merchants, key, transaction);
        merchantNames.set(key, merchantNames.get(key) ?? transaction.merchant);
        const categoryMerchants = merchantsByCategory.get(transaction.category) ?? new Map<string, Spending>();
        spend(categoryMerchants, key, transaction);
        merchantsByCategory.set(transaction.category, categoryMerchants);
      }
    }
    facts.push({ id: currency + ":despesas", label: "Despesas no período", currency, cents: summary.despesas, count: summary.contagem });
    facts.push({ id: currency + ":saldo", label: "Resultado do período", currency, cents: summary.saldo, count: summary.contagem });

    const byCategory = [...categories.entries()].sort((a, b) => b[1].cents - a[1].cents)
      .map(([key, { cents, count, months }]) => {
        const label = CATEGORIES[key];
        const id = currency + ":categoria:" + key;
        facts.push({ id, label, currency, cents, count });
        return { id, label, cents, count, activeMonths: [...months].sort() };
      });
    const byMerchant = [...merchants.entries()].sort((a, b) => b[1].cents - a[1].cents);
    const prominent = new Set([...byMerchant.slice(0, 12), ...byMerchant.filter(([, item]) => item.months.size > 1).slice(0, 12)]);
    const merchantsToShow = [...prominent].map(([key, { cents, count, months }], index) => {
      const id = currency + ":estabelecimento:" + index;
      const label = merchantNames.get(key)!;
      facts.push({ id, label, currency, cents, count });
      return { id, label, cents, count, activeMonths: [...months].sort() };
    });
    const monthly = [...months.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([period, values]) => {
      const id = currency + ":mes:" + period;
      facts.push({ id, label: "Despesas em " + period, currency, cents: values.despesas, count: values.contagem });
      return { id, period, ...values };
    });
    const cuts = Object.entries(cutTargets).flatMap(([targetCategory, percent]) => {
      const category = targetCategory as keyof typeof cutTargets;
      const spending = categories.get(category);
      if (!spending) return [];
      const period = reduction(spending.cents, percent);
      if (!period.savingsCents) return [];
      const id = currency + ":economia:" + category;
      const label = CATEGORIES[category];
      facts.push({ id, label: "Economia bruta simulada em " + label, currency, cents: period.savingsCents, count: spending.count });
      const monthly = spending.datedCents > 0 && months.size > 0
        ? reduction(Math.round(spending.datedCents / months.size), percent) : null;
      const rankedMerchants = [...(merchantsByCategory.get(category)?.entries() ?? [])]
        .sort((a, b) => b[1].cents - a[1].cents);
      const priorityMerchants = rankedMerchants.slice(0, 3);
      const ifood = category === "delivery" && rankedMerchants.find(([key]) => key === "ifood");
      if (ifood && !priorityMerchants.includes(ifood)) priorityMerchants.push(ifood);
      const merchantBreakdown = priorityMerchants.map(([key, item], index) => {
        const label = merchantNames.get(key)!;
        const merchantId = id + ":loja:" + index;
        facts.push({ id: merchantId, label: label + " · " + CATEGORIES[category], currency, cents: item.cents, count: item.count });
        return { id: merchantId, label, cents: item.cents, count: item.count };
      });
      return [{ id, category, label, percent, period, monthly, merchants: merchantBreakdown, count: spending.count }];
    }).sort((a, b) => b.period.savingsCents - a.period.savingsCents);
    return {
      currency, ...summary, categories: byCategory, merchants: merchantsToShow, months: monthly, cuts,
      savingsCents: cuts.reduce((sum, cut) => sum + cut.period.savingsCents, 0),
    };
  });
  return {
    documents, transactionCount: transactions.length, ambiguous, undated, groups, facts,
    coverage: { firstDate, lastDate, months: coveredMonths.size },
    possibleDuplicates: [...duplicates.values()].filter(sources => sources.size > 1).length,
  };
}

export type FinancialSummary = ReturnType<typeof consolidate>;

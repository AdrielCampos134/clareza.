export const SAMPLE_NAME = "extrato-ficticio.csv";
export const SAMPLE_CSV = `Data;Histórico;Valor;Moeda
2026-10-01;CRÉDITO SALÁRIO FICTÍCIO;5000,00;BRL
2026-10-02;ALUGUEL EXEMPLO;-1450,00;BRL
2026-10-04;SUPERMERCADO GIRASSOL LJ 021;-214,38;BRL
2026-10-07;APP*ENTREGA DA PRAÇA;-67,50;BRL
2026-10-10;CINEFLORA ASSINATURA;-49,90;BRL
2026-10-14;APP*ENTREGA DA PRAÇA;-58,90;BRL
2026-10-21;MOBILIDADE NORTE;-22,80;BRL
2026-11-01;CRÉDITO SALÁRIO FICTÍCIO;5000,00;BRL
2026-11-02;ALUGUEL EXEMPLO;-1450,00;BRL
2026-11-05;SUPERMERCADO GIRASSOL 00021;-256,14;BRL
2026-11-09;APP*ENTREGA DA PRAÇA;-78,40;BRL
2026-11-10;CINEFLORA ASSINATURA;-49,90;BRL
2026-11-14;APP*ENTREGA DA PRAÇA;-65,20;BRL
2026-11-20;MOBILIDADE NORTE;-29,10;BRL
2026-11-25;FARMÁCIA BOM DIA;-42,30;BRL
`;

const exampleExpenses = [
  ["iFood * Pedido fictício", 4280],
  ["Supermercado Girassol", 13849],
  ["Ônibus Linha Exemplo", 540],
  ["Café da Praça", 1150],
  ["Loja Horizonte", 6230],
  ["Farmácia do Bairro", 2960],
  ["iFood * Pedido fictício", 3850],
  ["Cinema Estrela", 3800],
  ["Padaria Central", 1535],
  ["Restaurante Jardim", 5270],
] as const;

export function threeMonthExample(entriesPerDay = 1) {
  const rows = ["Data;Histórico;Valor;Moeda"];
  let incomeCents = 0;
  let expensesCents = 0;
  let deliveryCents = 0;
  const add = (date: string, description: string, amount: number) => {
    const absolute = Math.abs(amount);
    const formatted = Math.floor(absolute / 100) + "," + String(absolute % 100).padStart(2, "0");
    rows.push([date, description, amount < 0 ? "-" + formatted : formatted, "BRL"].join(";"));
    if (amount > 0) incomeCents += amount;
    else expensesCents += absolute;
    if (description.startsWith("iFood")) deliveryCents += absolute;
  };
  for (let day = 0; day < 91; day++) {
    const date = new Date(Date.UTC(2026, 8, day + 1)).toISOString().slice(0, 10);
    if (date.endsWith("-01")) {
      add(date, "Salário fictício", 650_000);
      add(date, "Aluguel exemplo", -165_000);
      add(date, "Assinatura Cineflora", -4990);
    }
    for (let item = 0; item < entriesPerDay; item++) {
      const [description, cents] = exampleExpenses[(day + item) % exampleExpenses.length];
      add(date, description, -(cents + (day % 9) * 11 + item));
    }
  }
  return {
    csv: rows.join("\n"),
    count: rows.length - 1,
    incomeCents, expensesCents, deliveryCents,
  };
}

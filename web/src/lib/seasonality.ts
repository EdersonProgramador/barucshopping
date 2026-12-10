/**
 * Sazonalidade da Baruc Shopping — campanhas do varejo brasileiro.
 *
 * A loja é geral (vende de tudo), então as campanhas são as datas de maior
 * impacto no varejo nacional, não de um nicho. O tema ativo é escolhido
 * pela data atual; fora de qualquer janela, vale o tema padrão da loja.
 *
 * Para ADICIONAR uma data: acrescente um item em `SEASONS` com `id`,
 * `name`, `window` (função que devolve { start, end } para um ano),
 * textos de campanha, cores e `image` em /public/seasonal/.
 * Para TROCAR a janela de uma data, edite só a função `window` dela.
 * Para DESATIVAR uma data sem apagar, ponha `enabled: false`.
 *
 * Regras das datas (conferidas em 09/12/2026, fontes no relatório de UX):
 * - Carnaval: terça-feira, 47 dias antes da Páscoa (2026: 17/02; 2027: 09/02).
 * - Dia do Consumidor: 15/03 fixo; a Semana do Consumidor vai até 21/03.
 * - Páscoa: domingo, cálculo do Computus (2026: 05/04; 2027: 28/03).
 * - Dia das Mães: 2º domingo de maio (2026: 10/05; 2027: 09/05).
 * - Dia dos Namorados: 12/06 fixo.
 * - Dia dos Pais: 2º domingo de agosto (2026: 09/08; 2027: 08/08).
 * - Semana do Brasil: 1ª quinzena de setembro, ancorada no feriado de 07/09
 *   (a data oficial de cada ano é anunciada pelo governo; a janela cobre
 *   01/09 a 13/09 até confirmação).
 * - Dia das Crianças: 12/10 fixo.
 * - Black Friday: última sexta-feira de novembro (2026: 27/11; 2027: 26/11);
 *   a janela se estende até a Cyber Monday (segunda seguinte).
 * - Natal: 25/12 fixo.
 */

export interface SeasonalTheme {
  /** Identificador estável — também é o nome do arquivo em /seasonal/. */
  id: string;
  /** Nome da data, ex.: "Black Friday". */
  name: string;
  /** Data principal da campanha (para exibir "até 12 de junho" etc.). */
  label: string;
  /** Texto do selo no banner. */
  badge: string;
  /** Título da campanha (sem preço — preço nenhum é inventado aqui). */
  headline: string;
  /** Subtítulo da campanha. */
  subheadline: string;
  /** Texto do botão do banner. */
  cta: string;
  /** Cor de destaque do tema (hex). O dourado da marca aparece em todos. */
  accent: string;
  /** Gradiente de fundo do banner (CSS). */
  gradient: string;
  /** Caminho da imagem de fundo em /public/seasonal/ (null = só gradiente). */
  image: string | null;
  /** Janela da campanha naquele ano (início e fim, inclusivos). */
  window: (year: number) => { start: Date; end: Date };
  /** false tira a data do ar sem apagar a definição. */
  enabled?: boolean;
}

export const DEFAULT_THEME: SeasonalTheme = {
  id: 'default',
  name: 'Baruc Shopping',
  label: 'Ofertas todos os dias',
  badge: 'Baruc Shopping',
  headline: 'Tudo o que você procura, em um só lugar',
  subheadline:
    'Eletrônicos, casa e cozinha, moda, beleza, esporte e lazer, brinquedos e muito mais — com preço justo e entrega no prazo.',
  cta: 'Ver produtos',
  accent: '#D4AF37',
  gradient: 'linear-gradient(115deg, #141310 0%, #2a2110 100%)',
  image: null,
  window: () => ({ start: new Date(0), end: new Date(8640000000000000) }),
};

function day(year: number, month: number, dayOfMonth: number): Date {
  // Meio-dia local para evitar virada de fuso no limite da janela.
  return new Date(year, month - 1, dayOfMonth, 12, 0, 0, 0);
}

function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

/** Domingo de Páscoa pelo Computus (algoritmo gregoriano anônimo). */
export function easterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const dayOfMonth = ((h + l - 7 * m + 114) % 31) + 1;
  return day(year, month, dayOfMonth);
}

/** N-ésimo dia da semana do mês (ex.: 2º domingo de maio). */
function nthWeekdayOfMonth(year: number, month: number, weekday: number, n: number): Date {
  const first = day(year, month, 1);
  const offset = (weekday - first.getDay() + 7) % 7;
  return day(year, month, 1 + offset + (n - 1) * 7);
}

/** Último dia da semana do mês (ex.: última sexta de novembro). */
function lastWeekdayOfMonth(year: number, month: number, weekday: number): Date {
  const last = day(year, month + 1, 0); // dia 0 do mês seguinte = último dia
  const offset = (last.getDay() - weekday + 7) % 7;
  return day(year, month, last.getDate() - offset);
}

/** Segunda-feira seguinte a uma data (Cyber Monday = segunda após a Black Friday). */
function nextMonday(date: Date): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7));
  return d;
}

export const SEASONS: SeasonalTheme[] = [
  {
    id: 'carnaval',
    name: 'Carnaval',
    label: 'Folia com ofertas',
    badge: 'Carnaval',
    headline: 'Tudo para curtir a folia no Carnaval',
    subheadline:
      'Fantasias, acessórios, itens de viagem e tudo para o feriadão — aproveite antes da festa acabar.',
    cta: 'Ver produtos de Carnaval',
    accent: '#F5C518',
    gradient: 'linear-gradient(120deg, #3B0A5E 0%, #7C2D12 55%, #92400E 100%)',
    image: null,
    window: (year) => {
      const tuesday = addDays(easterSunday(year), -47);
      return { start: addDays(tuesday, -10), end: addDays(tuesday, 1) };
    },
  },
  {
    id: 'dia-do-consumidor',
    name: 'Dia do Consumidor',
    label: 'Semana do Consumidor · 15 de março',
    badge: 'Semana do Consumidor',
    headline: 'Semana do Consumidor: aproveite para comprar',
    subheadline:
      'Eletrônicos, casa, moda, beleza e muito mais em um só lugar — com entrega no prazo.',
    cta: 'Ver produtos',
    accent: '#2DD4BF',
    gradient: 'linear-gradient(120deg, #0F2A3D 0%, #155E75 55%, #3A2E0A 100%)',
    image: null,
    window: (year) => ({ start: day(year, 3, 8), end: day(year, 3, 21) }),
  },
  {
    id: 'pascoa',
    name: 'Páscoa',
    label: 'Páscoa',
    badge: 'Páscoa',
    headline: 'Páscoa: presentes e cestas para celebrar',
    subheadline:
      'Presentes e cestas para a família — peça a tempo de chegar para o domingo.',
    cta: 'Ver presentes de Páscoa',
    accent: '#C89B6A',
    gradient: 'linear-gradient(120deg, #2A1608 0%, #57351A 55%, #3A2E0A 100%)',
    image: null,
    window: (year) => {
      const easter = easterSunday(year);
      return { start: addDays(easter, -14), end: easter };
    },
  },
  {
    id: 'dia-das-maes',
    name: 'Dia das Mães',
    label: 'Dia das Mães · 2º domingo de maio',
    badge: 'Dia das Mães',
    headline: 'Dia das Mães: o presente certo para quem merece tudo',
    subheadline:
      'Moda, beleza, casa e eletrônicos — ideias de presente para todos os tipos de mãe, com entrega a tempo.',
    cta: 'Presentes para o Dia das Mães',
    accent: '#F472B6',
    gradient: 'linear-gradient(120deg, #3D0A24 0%, #7A2E52 55%, #3A2E0A 100%)',
    image: '/seasonal/dia-das-maes.jpg',
    window: (year) => {
      const mothers = nthWeekdayOfMonth(year, 5, 0, 2);
      return { start: addDays(mothers, -14), end: mothers };
    },
  },
  {
    id: 'dia-dos-namorados',
    name: 'Dia dos Namorados',
    label: 'Dia dos Namorados · 12 de junho',
    badge: 'Dia dos Namorados',
    headline: 'Dia dos Namorados: presenteie quem você ama',
    subheadline:
      'Presentes para ele e para ela — moda, perfumes, eletrônicos e kits românticos.',
    cta: 'Presentes para o Dia dos Namorados',
    accent: '#F87171',
    gradient: 'linear-gradient(120deg, #2A0A12 0%, #7F1D1D 55%, #3A2E0A 100%)',
    image: '/seasonal/dia-dos-namorados.jpg',
    window: (year) => ({ start: day(year, 6, 1), end: day(year, 6, 12) }),
  },
  {
    id: 'dia-dos-pais',
    name: 'Dia dos Pais',
    label: 'Dia dos Pais · 2º domingo de agosto',
    badge: 'Dia dos Pais',
    headline: 'Dia dos Pais: presentes para todos os tipos de pai',
    subheadline:
      'Eletrônicos, ferramentas, moda e esporte — o presente certo, com entrega a tempo.',
    cta: 'Presentes para o Dia dos Pais',
    accent: '#60A5FA',
    gradient: 'linear-gradient(120deg, #0A1A33 0%, #1E3A5F 55%, #3A2E0A 100%)',
    image: '/seasonal/dia-dos-pais.jpg',
    window: (year) => {
      const fathers = nthWeekdayOfMonth(year, 8, 0, 2);
      return { start: addDays(fathers, -14), end: fathers };
    },
  },
  {
    id: 'semana-do-brasil',
    name: 'Semana do Brasil',
    label: 'Semana do Brasil · setembro',
    badge: 'Semana do Brasil',
    headline: 'Semana do Brasil: tudo em um só lugar',
    subheadline:
      'A semana do varejo brasileiro — eletrônicos, casa, moda, beleza e muito mais em um só lugar.',
    cta: 'Ver produtos',
    accent: '#4ADE80',
    gradient: 'linear-gradient(120deg, #0A2E14 0%, #166534 55%, #A16207 100%)',
    image: null,
    window: (year) => ({ start: day(year, 9, 1), end: day(year, 9, 13) }),
  },
  {
    id: 'dia-das-criancas',
    name: 'Dia das Crianças',
    label: 'Dia das Crianças · 12 de outubro',
    badge: 'Dia das Crianças',
    headline: 'Dia das Crianças: diversão garantida',
    subheadline:
      'Brinquedos, jogos, livros e tudo para a criançada — presenteie com entrega a tempo.',
    cta: 'Presentes para o Dia das Crianças',
    accent: '#FB923C',
    gradient: 'linear-gradient(120deg, #2A1503 0%, #7C2D12 55%, #92400E 100%)',
    image: '/seasonal/dia-das-criancas.jpg',
    window: (year) => ({ start: day(year, 10, 1), end: day(year, 10, 12) }),
  },
  {
    id: 'black-friday',
    name: 'Black Friday',
    label: 'Black Friday · última sexta de novembro',
    badge: 'Black Friday',
    headline: 'Black Friday Baruc: a maior semana de compras do ano',
    subheadline:
      'Eletrônicos, casa, moda, beleza e muito mais em um só lugar — aproveite antes que acabe.',
    cta: 'Ver produtos da Black Friday',
    accent: '#FACC15',
    gradient: 'linear-gradient(120deg, #050505 0%, #1A1A2E 55%, #3A2E0A 100%)',
    image: '/seasonal/black-friday.jpg',
    window: (year) => {
      const friday = lastWeekdayOfMonth(year, 11, 5);
      return { start: addDays(friday, -14), end: nextMonday(friday) };
    },
  },
  {
    id: 'natal',
    name: 'Natal',
    label: 'Natal · 25 de dezembro',
    badge: 'Natal',
    headline: 'Natal Baruc: presentes para toda a família',
    subheadline:
      'Ideias de presente para todos — compre a tempo de chegar antes do dia 25.',
    cta: 'Presentes de Natal',
    accent: '#F87171',
    gradient: 'linear-gradient(120deg, #04160C 0%, #14532D 55%, #3A2E0A 100%)',
    image: '/seasonal/natal.jpg',
    window: (year) => ({ start: day(year, 12, 1), end: day(year, 12, 25) }),
  },
];

/** Tema da campanha ativa numa data (padrão: hoje). */
export function getSeasonalTheme(date: Date = new Date()): SeasonalTheme {
  const year = date.getFullYear();
  const active = SEASONS.filter((s) => s.enabled !== false).filter((s) => {
    const { start, end } = s.window(year);
    return date >= start && date <= end;
  });
  if (active.length === 0) return DEFAULT_THEME;
  // Se duas janelas se sobrepuserem, vale a que começou por último.
  active.sort((a, b) => b.window(year).start.getTime() - a.window(year).start.getTime());
  return active[0];
}

/** Dias restantes até o fim da janela da campanha (0 quando encerrada). */
export function daysLeftInSeason(theme: SeasonalTheme, date: Date = new Date()): number {
  const { end } = theme.window(date.getFullYear());
  const diff = Math.ceil((end.getTime() - date.getTime()) / 86_400_000);
  return Math.max(0, diff);
}

/** Próximas campanhas a partir de uma data (para planejar vitrine e estoque). */
export function listUpcomingSeasons(
  date: Date = new Date(),
  limit = 3
): { theme: SeasonalTheme; start: Date; end: Date }[] {
  const upcoming: { theme: SeasonalTheme; start: Date; end: Date }[] = [];
  for (const year of [date.getFullYear(), date.getFullYear() + 1]) {
    for (const theme of SEASONS.filter((s) => s.enabled !== false)) {
      const { start, end } = theme.window(year);
      if (end >= date) upcoming.push({ theme, start, end });
    }
  }
  upcoming.sort((a, b) => a.start.getTime() - b.start.getTime());
  return upcoming.slice(0, limit);
}

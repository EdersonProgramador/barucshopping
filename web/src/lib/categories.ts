/**
 * Departamentos genéricos da Baruc Shopping — a loja vende de tudo.
 *
 * Usados como atalhos na home enquanto ainda não há categorias cadastradas
 * no banco (os departamentos reais passam a vir da API assim que os
 * primeiros produtos forem importados). Cada atalho abre o catálogo com
 * uma busca pelo termo do departamento — nada aqui cria produto ou
 * categoria no banco.
 */
export interface Department {
  /** Nome exibido no atalho. */
  name: string;
  /** Termo buscado no catálogo ao clicar. */
  search: string;
}

export const DEPARTMENTS: Department[] = [
  { name: 'Eletrônicos', search: 'eletrônicos' },
  { name: 'Casa e Cozinha', search: 'casa' },
  { name: 'Moda', search: 'moda' },
  { name: 'Beleza', search: 'beleza' },
  { name: 'Esporte e Lazer', search: 'esporte' },
  { name: 'Brinquedos', search: 'brinquedos' },
  { name: 'Ferramentas', search: 'ferramentas' },
  { name: 'Pet', search: 'pet' },
  { name: 'Bebês e Crianças', search: 'bebê' },
  { name: 'Automotivo', search: 'automotivo' },
];

/**
 * Paginacao paralela de 1000 linhas (limite do PostgREST por resposta).
 *
 * Buscar 20.000 linhas = 20 round-trips. Em serie, com ~320ms de latencia cada,
 * isso passa de 6s so de espera de rede. Aqui as paginas vao em ondas de
 * CONCURRENCY, entao o custo cai de "latencia x paginas" para
 * "latencia x ondas".
 *
 * Nao precisa de COUNT: para quando alguma pagina da onda vem incompleta.
 * Desperdicio maximo no fim: CONCURRENCY-1 requisicoes vazias.
 *
 * ATENCAO: o resultado so fica consistente se a query tiver ordenacao
 * deterministica (ORDER BY com desempate unico). Sem isso, duas paginas
 * paralelas podem devolver a mesma linha e outra ficar de fora.
 */
export const PAGE_SIZE = 10000;
const CONCURRENCY = 1;

export async function fetchAllRowsParallel<T>(
  build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>,
): Promise<T[]> {
  const out: T[] = [];
  for (let base = 0; ; base += CONCURRENCY) {
    const wave: PromiseLike<{ data: T[] | null; error: any }>[] = [];
    for (let k = 0; k < CONCURRENCY; k++) {
      const from = (base + k) * PAGE_SIZE;
      wave.push(build(from, from + PAGE_SIZE - 1));
    }
    const results = await Promise.all(wave);
    let end = false;
    for (const r of results) {
      if (r.error) throw r.error;
      const rows = r.data || [];
      out.push(...rows);
      if (rows.length < PAGE_SIZE) end = true;
    }
    if (end) break;
  }
  return out;
}
// Dashboard do Controle de Avarias (modelo Dashboard_de_Controle_de_Avarias.html,
// com dados ao vivo da tabela avarias): KPIs, rosca por loja, resultado por
// estabelecimento, insights, fornecedores com busca/ordenação e categorias.
import { sb, listar, traduzErro } from '../api.js?v=20261212f';
import * as ui from '../ui.js?v=20261212f';

const moeda = (v) => (Number(v) || 0).toLocaleString('pt-BR', {
  style: 'currency', currency: 'BRL',
});
const qtdFmt = (v) => ui.num(v, 3).replace(/,?0+$/, '');
const CORES_LOJA = ['#2563eb', '#7c3aed', '#0891b2', '#d97706'];
const LIMITE_FORNECEDORES = 50;

export async function render(raiz, ctx) {
  ctx.setTitulo('Dashboard');
  raiz.innerHTML = '<div class="carregando">Carregando…</div>';

  const lojas = await listar('arm_lojas', { ordem: 'nome' });
  const nomeLoja = new Map(lojas.map((l) => [l.id, l.nome]));

  // busca todas as avarias (só os campos do dashboard), paginando de 1000 em 1000
  const avarias = [];
  try {
    for (;;) {
      const { data, error } = await sb.from('avarias')
        .select('loja_id, cod_fornecedor, fornecedor, categoria, quantidade, valor_total, data')
        .range(avarias.length, avarias.length + 999);
      if (error) throw new Error(traduzErro(error));
      avarias.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
  } catch (erro) {
    raiz.innerHTML = `<div class="cartao"><h2>Dashboard</h2>
      <p class="vazio">Não foi possível carregar as avarias: ${ui.esc(erro.message)}</p></div>`;
    ui.toast(`Erro ao carregar avarias: ${erro.message}`, 'erro');
    return;
  }

  if (!avarias.length) {
    raiz.innerHTML = `<div class="cartao"><h2>Dashboard</h2>
      <p class="vazio">Nenhuma avaria registrada ainda. Cadastre em
      <a href="#/avarias">Controle de Avarias</a>.</p></div>`;
    return;
  }

  const totalRegistros = avarias.length;
  const totalValor = avarias.reduce((s, a) => s + (Number(a.valor_total) || 0), 0);
  const totalQtd = avarias.reduce((s, a) => s + (Number(a.quantidade) || 0), 0);
  const lojasComAvaria = new Set(avarias.map((a) => a.loja_id).filter(Boolean)).size;
  const posicao = avarias.reduce(
    (max, a) => (a.data && a.data > max ? a.data : max), '');
  const pct = (valor) => (totalValor > 0 ? (valor / totalValor) * 100 : 0);

  function agrupar(chaveFn, rotuloVazio) {
    const mapa = new Map();
    for (const a of avarias) {
      const chave = chaveFn(a) || rotuloVazio;
      const g = mapa.get(chave) || { rotulo: chave, registros: 0, quantidade: 0, valor: 0 };
      g.registros += 1;
      g.quantidade += Number(a.quantidade) || 0;
      g.valor += Number(a.valor_total) || 0;
      mapa.set(chave, g);
    }
    return [...mapa.values()].sort((x, y) => y.valor - x.valor);
  }

  const porLoja = agrupar((a) => nomeLoja.get(a.loja_id), 'Sem estabelecimento');
  const porFornecedor = agrupar(
    (a) => [a.cod_fornecedor, a.fornecedor].filter(Boolean).join(' - '),
    'Sem fornecedor');
  const porCategoria = agrupar((a) => a.categoria, 'SEM CATEGORIA');

  // ---------- KPIs ----------
  const kpis = [
    ['Avarias registradas', ui.num(totalRegistros, 0), 'registros lançados', ''],
    ['Quantidade total', qtdFmt(totalQtd), 'unidades avariadas', ''],
    ['Valor total', moeda(totalValor), 'soma das avarias', 'dash-kpi-destaque'],
    ['Lojas com avaria', ui.num(lojasComAvaria, 0), 'estabelecimentos com registro', ''],
    ['Valor médio por registro', moeda(totalRegistros ? totalValor / totalRegistros : 0),
      'ticket médio da avaria', ''],
    ['Custo médio por unidade', moeda(totalQtd ? totalValor / totalQtd : 0),
      'valor ÷ quantidade', ''],
  ];

  // ---------- rosca por loja ----------
  const R = 15.915;
  let desloc = 0;
  const segmentos = porLoja.map((l, i) => {
    const p = pct(l.valor);
    const traco = Math.max(p - 0.4, 0);
    const s = `<circle cx="21" cy="21" r="${R}" fill="none"
      stroke="${CORES_LOJA[i % CORES_LOJA.length]}" stroke-width="6"
      stroke-dasharray="${traco} ${100 - traco}"
      stroke-dashoffset="${25 - desloc}">
      <title>${ui.esc(l.rotulo)}: ${ui.pct(p)}</title></circle>`;
    desloc += p;
    return s;
  }).join('');
  const rosca = `
    <svg class="dash-rosca" width="200" height="200" viewBox="0 0 42 42" role="img"
         aria-label="Participação de cada loja no valor das avarias">
      <circle cx="21" cy="21" r="${R}" fill="none" stroke="#e8edf5" stroke-width="6"/>
      ${segmentos}
      <text x="21" y="20.5" text-anchor="middle" font-size="3.6" font-weight="700"
            fill="#0f1b2d">${ui.esc(moeda(totalValor))}</text>
      <text x="21" y="25" text-anchor="middle" font-size="2.2" fill="#64748b">valor total</text>
    </svg>
    <div class="dash-legenda">
      ${porLoja.map((l, i) => `<div>
        <i style="background:${CORES_LOJA[i % CORES_LOJA.length]}"></i>
        ${ui.esc(l.rotulo)}<b>${ui.pct(pct(l.valor))}</b></div>`).join('')}
    </div>`;

  // ---------- tabela por estabelecimento ----------
  const maxLoja = Math.max(...porLoja.map((l) => l.valor), 0);
  const tabelaLojas = `
    <div class="tabela-rolagem"><table class="dash-tabela">
      <thead><tr>
        <th>Estabelecimento</th><th class="num">Avarias</th>
        <th class="num">Quantidade</th><th class="num">% valor</th>
        <th class="num">Valor</th><th></th>
      </tr></thead>
      <tbody>
        ${porLoja.map((l) => `<tr>
          <td>${ui.esc(l.rotulo)}</td>
          <td class="num">${ui.num(l.registros, 0)}</td>
          <td class="num">${qtdFmt(l.quantidade)}</td>
          <td class="num">${ui.pct(pct(l.valor))}</td>
          <td class="num">${moeda(l.valor)}</td>
          <td class="dash-barra-cel"><div class="dash-barra"><i style="width:${
            maxLoja > 0 ? Math.max(2, (l.valor / maxLoja) * 100) : 0}%"></i></div></td>
        </tr>`).join('')}
      </tbody>
      <tfoot><tr>
        <td>Total</td>
        <td class="num">${ui.num(totalRegistros, 0)}</td>
        <td class="num">${qtdFmt(totalQtd)}</td>
        <td class="num">100,00%</td>
        <td class="num">${moeda(totalValor)}</td>
        <td></td>
      </tr></tfoot>
    </table></div>`;

  // ---------- insights ----------
  const topCategorias = porCategoria.slice(0, 4);
  const somaTopCategorias = topCategorias.reduce((s, c) => s + c.valor, 0);
  const topFornecedores = porFornecedor.slice(0, 2);
  const somaTopFornecedores = topFornecedores.reduce((s, f) => s + f.valor, 0);
  const lojaMaiorValor = porLoja[0];
  const lojaMaiorMedia = [...porLoja].sort(
    (a, b) => (b.valor / b.registros) - (a.valor / a.registros))[0];
  const categoriaMaiorTicket = [...porCategoria].sort(
    (a, b) => (b.valor / b.registros) - (a.valor / a.registros))[0];
  const nomes = (grupos) => grupos.map((g) => g.rotulo).join(', ');

  const insights = [
    ['◎', 'Concentração por categoria',
      `As ${topCategorias.length} maiores categorias (${nomes(topCategorias)}) ` +
      `somam ${ui.pct(pct(somaTopCategorias))} do valor perdido.`],
    ['▦', 'Concentração por fornecedor',
      `${nomes(topFornecedores)} respondem por ${ui.pct(pct(somaTopFornecedores))} ` +
      'do valor total. Boa base para negociar trocas e bonificações.'],
    ['▤', 'Loja em destaque',
      `${lojaMaiorValor.rotulo} lidera em valor (${moeda(lojaMaiorValor.valor)}). ` +
      `Já ${lojaMaiorMedia.rotulo} tem a maior avaria média por registro: ` +
      `${moeda(lojaMaiorMedia.valor / lojaMaiorMedia.registros)}.`],
    ['⚠', 'Categoria de maior ticket',
      `${categoriaMaiorTicket.rotulo} tem a avaria mais cara por registro ` +
      `(${moeda(categoriaMaiorTicket.valor / categoriaMaiorTicket.registros)}), ` +
      `com ${ui.num(categoriaMaiorTicket.registros, 0)} ocorrências.`],
  ];

  raiz.innerHTML = `
    <div class="dash-cabecalho">
      <h1>Controle de Avarias
        <small>Claeck Supermercados · visão consolidada das ${ui.num(lojasComAvaria, 0)}
        lojas · posição de ${ui.dataBR(posicao)}</small>
      </h1>
    </div>

    <section class="dash-grade dash-kpis">
      ${kpis.map((k) => `<div class="cartao dash-kpi ${k[3]}">
        <div class="dash-kpi-rotulo">${k[0]}</div>
        <div class="dash-kpi-valor">${k[1]}</div>
        <div class="dash-kpi-sub">${k[2]}</div>
      </div>`).join('')}
    </section>

    <section class="dash-grade dash-duas">
      <div class="cartao"><h2>Valor por loja</h2>
        <div class="dash-rosca-caixa">${rosca}</div>
      </div>
      <div class="cartao"><h2>Resultado por estabelecimento</h2>${tabelaLojas}</div>
    </section>

    <section class="dash-grade dash-insights">
      ${insights.map((i) => `<div class="cartao dash-insight">
        <div class="dash-insight-icone" aria-hidden="true">${i[0]}</div>
        <div><strong>${ui.esc(i[1])}</strong><p>${ui.esc(i[2])}</p></div>
      </div>`).join('')}
    </section>

    <section class="cartao dash-secao">
      <h2>Fornecedores com mais avarias <span class="dash-contagem" id="dash-forn-contagem"></span></h2>
      <div class="dash-ferramentas">
        <input id="dash-forn-busca" placeholder="Buscar fornecedor…" aria-label="Buscar fornecedor">
        <select id="dash-forn-ordem" aria-label="Ordenar fornecedores">
          <option value="valor">Ordenar por valor</option>
          <option value="quantidade">Ordenar por quantidade</option>
          <option value="registros">Ordenar por registros</option>
        </select>
      </div>
      <div id="dash-forn-lista"></div>
    </section>

    <section class="cartao dash-secao">
      <h2>Resultado por categoria</h2>
      <div class="dash-pills" id="dash-cat-pills"></div>
      <div id="dash-cat-lista"></div>
    </section>

    <p class="dash-rodape">Valores em R$ · fornecedores e categorias exibem todos os
    itens do relatório · desenvolvido para JMarySystems</p>`;

  // ---------- fornecedores: busca + ordenação (todos, teto de exibição) ----------
  const buscaEl = raiz.querySelector('#dash-forn-busca');
  const ordemEl = raiz.querySelector('#dash-forn-ordem');
  const listaFornEl = raiz.querySelector('#dash-forn-lista');
  const contagemEl = raiz.querySelector('#dash-forn-contagem');

  function renderFornecedores() {
    const termo = buscaEl.value.trim().toLowerCase();
    const chave = ordemEl.value;
    const filtrados = porFornecedor
      .filter((f) => f.rotulo.toLowerCase().includes(termo))
      .sort((a, b) => b[chave] - a[chave]);
    const maximo = Math.max(...filtrados.map((f) => f[chave]), 1);
    const exibidos = filtrados.slice(0, LIMITE_FORNECEDORES);

    contagemEl.textContent = `${ui.num(filtrados.length, 0)} de ${ui.num(porFornecedor.length, 0)}`;
    if (!filtrados.length) {
      listaFornEl.innerHTML = '<p class="vazio">Nenhum fornecedor encontrado.</p>';
      return;
    }
    listaFornEl.innerHTML = exibidos.map((f) => `
      <div class="dash-linha">
        <div class="dash-linha-nome" title="${ui.esc(f.rotulo)}">${ui.esc(f.rotulo)}
          <small>${ui.num(f.registros, 0)} registros · ${qtdFmt(f.quantidade)} un ·
          ${ui.pct(pct(f.valor))} do total</small>
        </div>
        <div class="dash-barra"><i style="width:${Math.max(2, (f[chave] / maximo) * 100)}%"></i></div>
        <div class="dash-linha-valor">${moeda(f.valor)}</div>
      </div>`).join('')
      + (filtrados.length > LIMITE_FORNECEDORES
        ? `<p class="dash-nota">mostrando ${LIMITE_FORNECEDORES} de ${
          ui.num(filtrados.length, 0)} — refine a busca</p>`
        : '');
  }
  buscaEl.addEventListener('input', renderFornecedores);
  ordemEl.addEventListener('change', renderFornecedores);
  renderFornecedores();

  // ---------- categorias: pills valor/quantidade/registros ----------
  const MODOS_CATEGORIA = [
    ['valor', 'Valor (R$)'],
    ['quantidade', 'Quantidade'],
    ['registros', 'Registros'],
  ];
  let modoCategoria = 'valor';
  const pillsEl = raiz.querySelector('#dash-cat-pills');
  const listaCatEl = raiz.querySelector('#dash-cat-lista');

  function renderCategorias() {
    pillsEl.innerHTML = MODOS_CATEGORIA.map(([valor, rotulo]) =>
      `<button type="button" class="dash-pill ${valor === modoCategoria ? 'dash-pill-ativa' : ''}"
        data-modo="${valor}">${rotulo}</button>`).join('');
    const ordenadas = [...porCategoria].sort((a, b) => b[modoCategoria] - a[modoCategoria]);
    const maximo = Math.max(...ordenadas.map((c) => c[modoCategoria]), 1);
    listaCatEl.innerHTML = ordenadas.map((c) => `
      <div class="dash-linha">
        <div class="dash-linha-nome" title="${ui.esc(c.rotulo)}">${ui.esc(c.rotulo)}
          <small>${ui.num(c.registros, 0)} registros · ${qtdFmt(c.quantidade)} un</small>
        </div>
        <div class="dash-barra"><i style="width:${Math.max(2, (c[modoCategoria] / maximo) * 100)}%"></i></div>
        <div class="dash-linha-valor">${modoCategoria === 'valor'
          ? moeda(c.valor) : qtdFmt(c[modoCategoria])}</div>
      </div>`).join('');
    pillsEl.querySelectorAll('.dash-pill').forEach((botao) => {
      botao.addEventListener('click', () => {
        modoCategoria = botao.dataset.modo;
        renderCategorias();
      });
    });
  }
  renderCategorias();
}

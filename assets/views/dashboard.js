// Dashboard do Controle de Avarias (modelo do Dashboard do Pedido de Compra):
// cards de resumo + resultado por estabelecimento, fornecedor e categoria.
import { sb, listar, traduzErro } from '../api.js?v=20261212a';
import * as ui from '../ui.js?v=20261212a';

const moeda = (v) => (Number(v) || 0).toLocaleString('pt-BR', {
  style: 'currency', currency: 'BRL',
});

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
        .select('loja_id, fornecedor, categoria, quantidade, valor_total')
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

  const totalValor = avarias.reduce((s, a) => s + (Number(a.valor_total) || 0), 0);
  const totalQtd = avarias.reduce((s, a) => s + (Number(a.quantidade) || 0), 0);
  const lojasComAvaria = new Set(avarias.map((a) => a.loja_id).filter(Boolean)).size;

  function agrupar(chaveFn, rotuloVazio) {
    const mapa = new Map();
    for (const a of avarias) {
      const chave = chaveFn(a) || rotuloVazio;
      const g = mapa.get(chave) || { rotulo: chave, avarias: 0, quantidade: 0, valor: 0 };
      g.avarias += 1;
      g.quantidade += Number(a.quantidade) || 0;
      g.valor += Number(a.valor_total) || 0;
      mapa.set(chave, g);
    }
    return [...mapa.values()].sort((x, y) => y.valor - x.valor);
  }

  const porLoja = agrupar((a) => nomeLoja.get(a.loja_id), 'Sem estabelecimento');
  const porFornecedor = agrupar((a) => a.fornecedor, 'Sem fornecedor').slice(0, 15);
  const porCategoria = agrupar((a) => a.categoria, 'SEM CATEGORIA');

  const pct = (valor) => (totalValor > 0 ? (valor / totalValor) * 100 : 0);
  const barra = (valor, maximo) => `
    <td class="barra-cel"><div class="barra"><div style="width:${
      maximo > 0 ? Math.max(2, (valor / maximo) * 100) : 0}%"></div></div></td>`;

  function tabelaResultado(titulo, colunaRotulo, grupos, comPercentual = true) {
    const maximo = Math.max(...grupos.map((g) => g.valor), 0);
    return `
    <div class="cartao" style="margin-bottom:16px">
      <div class="cartao-topo"><h2>${ui.esc(titulo)}</h2></div>
      <div class="tabela-rolagem"><table>
        <thead><tr>
          <th>${ui.esc(colunaRotulo)}</th>
          <th class="num">Avarias</th>
          <th class="num">Quantidade</th>
          ${comPercentual ? '<th class="num">%</th>' : ''}
          <th class="num">Valor</th><th></th>
        </tr></thead>
        <tbody>
          ${grupos.map((g) => `<tr>
            <td>${ui.esc(g.rotulo)}</td>
            <td class="num">${ui.num(g.avarias, 0)}</td>
            <td class="num">${ui.num(g.quantidade, 3).replace(/,?0+$/, '')}</td>
            ${comPercentual ? `<td class="num">${ui.pct(pct(g.valor))}</td>` : ''}
            <td class="num">${moeda(g.valor)}</td>
            ${barra(g.valor, maximo)}
          </tr>`).join('')}
          <tr>
            <td><b>TOTAL</b></td>
            <td class="num"><b>${ui.num(avarias.length, 0)}</b></td>
            <td class="num"><b>${ui.num(totalQtd, 3).replace(/,?0+$/, '')}</b></td>
            ${comPercentual ? '<td class="num"><b>100,00%</b></td>' : ''}
            <td class="num"><b>${moeda(totalValor)}</b></td>
            <td></td>
          </tr>
        </tbody>
      </table></div>
    </div>`;
  }

  raiz.innerHTML = `
    <div class="kpis">
      <div class="kpi">
        <div class="rotulo">Avarias registradas</div>
        <div class="valor">${ui.num(avarias.length, 0)}</div>
        <div class="detalhe">registros de avaria lançados</div>
      </div>
      <div class="kpi">
        <div class="rotulo">Quantidade total</div>
        <div class="valor">${ui.num(totalQtd, 3).replace(/,?0+$/, '')}</div>
        <div class="detalhe">unidades avariadas</div>
      </div>
      <div class="kpi">
        <div class="rotulo">Valor total</div>
        <div class="valor">${moeda(totalValor)}</div>
        <div class="detalhe">soma das avarias</div>
      </div>
      <div class="kpi">
        <div class="rotulo">Lojas com avaria</div>
        <div class="valor">${ui.num(lojasComAvaria, 0)}</div>
        <div class="detalhe">estabelecimentos com registro</div>
      </div>
    </div>
    ${tabelaResultado('Resultado por estabelecimento', 'Estabelecimento', porLoja)}
    ${tabelaResultado('Resultado por fornecedor', 'Fornecedor', porFornecedor)}
    ${tabelaResultado('Resultado por categoria', 'Categoria', porCategoria, false)}`;
}

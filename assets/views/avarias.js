// Controle de Avarias: pesquisa, cadastro, importação e exportação.
// Tabela: avarias (loja_id, produto_id, sku, ean, descricao, fornecedor_id,
// cod_fornecedor, fornecedor, categoria, valor_unitario, quantidade,
// valor_total, numero_avaria, data).
import { sb, listar, criar, atualizar, excluir, traduzErro } from '../api.js?v=20261220a';
import * as ui from '../ui.js?v=20261220a';

const TAMANHO = 100;
const limparTermo = (t) => String(t || '').replace(/[%,()]/g, ' ').trim();
const moeda = (v) => (Number(v) || 0).toLocaleString('pt-BR', {
  style: 'currency', currency: 'BRL',
});

/** "1.234,56" | "1234.56" | 1234.56 -> número (ou null). */
function numero(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let s = String(v).trim().replace(/[R$\s]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const hojeISO = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

export async function render(raiz, ctx) {
  ctx.setTitulo('Controle de Avarias');

  const podeEditar = ctx.pode('controle_avarias', 'editar')
    || ctx.pode('controle_avarias', 'cadastrar');
  const podeExcluir = ctx.pode('controle_avarias', 'excluir')
    || ctx.pode('controle_avarias', 'editar');

  const lojas = await listar('arm_lojas', { ordem: 'nome' });
  const nomeLoja = new Map(lojas.map((l) => [l.id, l.nome]));

  let lojaId = '';
  let termoCodigo = '';
  let termoDescricao = '';
  let termoCodFornecedor = '';
  let termoFornecedor = '';
  let carregadas = [];
  let temMais = false;
  let pedido = 0;

  raiz.innerHTML = `
    <div class="cartao" style="margin-bottom:16px">
      <div class="cartao-topo"><h2>Controle de Avarias</h2></div>
      <div class="grade" style="grid-template-columns:repeat(auto-fit,minmax(180px,1fr))">
        <label class="campo"><span>Loja</span>
          <select id="filtro-loja">
            <option value="" selected>Todas as lojas</option>
            ${lojas.map((l) => `<option value="${ui.esc(l.id)}">${ui.esc(l.nome)}</option>`).join('')}
          </select></label>
        <label class="campo"><span>Código do produto (SKU ou EAN)</span>
          <input type="search" id="filtro-codigo" placeholder="Ex.: 104233 ou 90186"></label>
        <label class="campo"><span>Descrição do produto</span>
          <input type="search" id="filtro-descricao" placeholder="Ex.: PATINHO"></label>
        <label class="campo"><span>Código do fornecedor (CNPJ/CPF ou código)</span>
          <input type="search" id="filtro-cod-fornecedor" placeholder="Ex.: 13406 ou 59.795.061"></label>
        <label class="campo"><span>Descrição do fornecedor</span>
          <input type="search" id="filtro-fornecedor" placeholder="Nome do fornecedor"></label>
      </div>
    </div>

    <div class="cartao">
      <div class="cartao-topo">
        <h2>Avarias</h2>
        <div class="linha-acoes">
          <span class="sub" id="resumo"></span>
          <button type="button" class="botao-pequeno" id="exportar">Exportar Planilha</button>
          ${podeEditar ? '<button type="button" class="botao-pequeno" id="importar">Importar Planilha Produtos</button>' : ''}
          ${podeEditar ? '<button type="button" class="botao-primario" id="adicionar">Adicionar Produto</button>' : ''}
          <button type="button" class="botao-pequeno" id="gerar-relatorio">Gerar Relatório</button>
        </div>
      </div>
      <div id="fornecedor-titulo" hidden
        style="font-size:20px;font-weight:800;margin:2px 0 10px"></div>
      <input type="file" id="arquivo" accept=".xlsx,.xls,.csv" hidden>
      <div id="tabela"><div class="carregando">Carregando…</div></div>
      <div id="mais" style="margin-top:12px"></div>
    </div>`;

  const alvo = raiz.querySelector('#tabela');
  const resumo = raiz.querySelector('#resumo');
  const fornecedorTitulo = raiz.querySelector('#fornecedor-titulo');
  const alvoMais = raiz.querySelector('#mais');

  function montarQuery() {
    let q = sb.from('avarias').select('*');
    if (lojaId) q = q.eq('loja_id', lojaId);
    const codigo = limparTermo(termoCodigo);
    if (codigo) q = q.or(`sku.ilike.%${codigo}%,ean.ilike.%${codigo}%`);
    const descricao = limparTermo(termoDescricao);
    if (descricao) q = q.ilike('descricao', `%${descricao}%`);
    const codForn = limparTermo(termoCodFornecedor);
    if (codForn) q = q.ilike('cod_fornecedor', `%${codForn}%`);
    const fornecedor = limparTermo(termoFornecedor);
    if (fornecedor) q = q.ilike('fornecedor', `%${fornecedor}%`);
    return q
      .order('data', { ascending: false, nullsFirst: false })
      .order('criado_em', { ascending: false });
  }

  async function carregar(reiniciar = true) {
    const meuPedido = ++pedido;
    if (reiniciar) carregadas = [];
    try {
      const { data, error } = await montarQuery()
        .range(carregadas.length, carregadas.length + TAMANHO);
      if (error) throw new Error(traduzErro(error));
      if (meuPedido !== pedido) return;
      temMais = (data || []).length > TAMANHO;
      carregadas = carregadas.concat((data || []).slice(0, TAMANHO));
      desenhar();
    } catch (erro) {
      if (meuPedido !== pedido) return;
      alvo.innerHTML = `<p class="vazio">Não foi possível carregar as avarias: ${
        ui.esc(erro.message)}</p>`;
      resumo.textContent = '';
      alvoMais.innerHTML = '';
      ui.toast(`Erro ao carregar avarias: ${erro.message}`, 'erro');
    }
  }

  function desenhar() {
    // Pesquisa por fornecedor (código ou descrição): mostra código e nome
    // dele em destaque abaixo de "Avarias", como no Produtos por Fornecedor.
    const pesquisandoFornecedor = termoCodFornecedor.trim()
      || termoFornecedor.trim();
    let rotuloFornecedor = '';
    if (pesquisandoFornecedor && carregadas.length) {
      const unicos = new Map();
      for (const a of carregadas) {
        const codigo = String(a.cod_fornecedor || '').trim();
        const nome = String(a.fornecedor || '').trim();
        if (codigo || nome) unicos.set(`${codigo}||${nome}`, { codigo, nome });
      }
      const lista = [...unicos.values()];
      const exato = termoCodFornecedor.trim()
        ? lista.find((f) => f.codigo === termoCodFornecedor.trim())
        : null;
      const escolhido = exato || (lista.length === 1 ? lista[0] : null);
      if (escolhido) {
        rotuloFornecedor = [escolhido.codigo, escolhido.nome]
          .filter(Boolean).join(' ');
      }
    }
    fornecedorTitulo.textContent = rotuloFornecedor;
    fornecedorTitulo.hidden = !rotuloFornecedor;

    const totalValor = carregadas.reduce((s, a) => s + (Number(a.valor_total) || 0), 0);
    resumo.textContent = `${ui.num(carregadas.length, 0)} avaria(s) carregada(s)`
      + `${temMais ? ' — há mais' : ''} · ${moeda(totalValor)}`;

    if (!carregadas.length) {
      alvo.innerHTML = '<p class="vazio">Nenhuma avaria encontrada.</p>';
      alvoMais.innerHTML = '';
      return;
    }

    alvo.innerHTML = `
      <div class="tabela-rolagem"><table>
        <thead><tr>
          <th>SKU</th><th>EAN</th><th>Descrição do Produto</th><th>Loja</th>
          <th class="num">Valor Unitário</th><th class="num">Quantidade</th>
          <th class="num">Valor Total</th><th>Data</th><th>Nº Avaria</th>
          ${podeEditar || podeExcluir ? '<th></th>' : ''}
        </tr></thead>
        <tbody>
          ${carregadas.map((a) => `<tr>
            <td>${ui.esc(a.sku || '—')}</td>
            <td>${ui.esc(a.ean || '—')}</td>
            <td>${ui.esc(a.descricao || '—')}</td>
            <td>${ui.esc((nomeLoja.get(a.loja_id) || '').replace(/^LOJA\s*/i, '') || '—')}</td>
            <td class="num">${moeda(a.valor_unitario)}</td>
            <td class="num">${ui.num(a.quantidade, 3).replace(/,?0+$/, '')}</td>
            <td class="num">${moeda(a.valor_total)}</td>
            <td>${ui.dataBR(a.data)}</td>
            <td>${ui.esc(a.numero_avaria || '—')}</td>
            ${podeEditar || podeExcluir ? `<td><div class="linha-acoes">
              ${podeEditar ? `<button type="button" class="botao-pequeno"
                data-editar="${ui.esc(a.id)}">Editar</button>` : ''}
              ${podeExcluir ? `<button type="button" class="botao-pequeno botao-perigo"
                data-remover="${ui.esc(a.id)}">Remover</button>` : ''}
            </div></td>` : ''}
          </tr>`).join('')}
        </tbody>
      </table></div>`;

    alvoMais.innerHTML = temMais
      ? `<button type="button" class="botao-pequeno" id="carregar-mais">
           Carregar mais (${ui.num(carregadas.length, 0)} carregadas)</button>`
      : '';
    alvoMais.querySelector('#carregar-mais')
      ?.addEventListener('click', () => carregar(false));

    for (const b of alvo.querySelectorAll('[data-editar]')) {
      b.addEventListener('click', () => {
        const avaria = carregadas.find((a) => a.id === b.dataset.editar);
        if (avaria) abrirFormulario(avaria);
      });
    }
    for (const b of alvo.querySelectorAll('[data-remover]')) {
      b.addEventListener('click', async () => {
        const avaria = carregadas.find((a) => a.id === b.dataset.remover);
        if (!avaria) return;
        if (!confirm(`Remover a avaria do produto ${avaria.sku || ''} `
          + `${avaria.descricao || ''} (${moeda(avaria.valor_total)})?`)) return;
        try {
          await excluir('avarias', avaria.id);
          ui.toast('Avaria removida.');
          carregar(true);
        } catch (erro) {
          ui.toast(erro.message, 'erro');
        }
      });
    }
  }

  // ------------------------------------------------------- adicionar / editar
  function abrirFormulario(avaria = null) {
    const editando = !!avaria;
    let produto = avaria?.produto_id
      ? { id: avaria.produto_id, sku: avaria.sku, ean: avaria.ean,
          descricao: avaria.descricao, categoria: avaria.categoria }
      : null;
    let fornecedor = avaria?.fornecedor_id || avaria?.fornecedor
      ? { id: avaria.fornecedor_id || null, codigo: avaria.cod_fornecedor || '',
          nome: avaria.fornecedor || '' }
      : null;
    const fornecedoresSugeridos = new Map();

    const { corpo, fechar } = ui.modal({
      titulo: editando ? 'Editar avaria' : 'Adicionar Produto',
      largura: '640px',
      corpo: `
      <form id="form-avaria">
        <div class="grade grade-2">
          <label class="campo"><span>Loja *</span>
            <select name="loja_id" required>
              <option value="">Selecione a loja</option>
              ${lojas.map((l) => `<option value="${ui.esc(l.id)}" ${
                avaria?.loja_id === l.id ? 'selected' : ''}>${ui.esc(l.nome)}</option>`).join('')}
            </select></label>
          <label class="campo"><span>Data *</span>
            <input type="date" name="data" required
              value="${ui.esc(avaria?.data || hojeISO())}"></label>
        </div>
        <label class="campo"><span>SKU ou EAN do produto *</span>
          <span style="display:flex;gap:8px">
            <input name="codigo_produto" required style="flex:1"
              placeholder="Digite o SKU ou EAN e clique em Buscar"
              value="${ui.esc(avaria?.sku || '')}">
            <button type="button" class="botao-pequeno" id="buscar-produto">Buscar</button>
          </span></label>
        <div id="produto-info" class="sub" style="margin:-4px 0 10px"></div>
        <div class="grade grade-2">
          <label class="campo"><span>Descrição do produto</span>
            <input name="descricao" value="${ui.esc(avaria?.descricao || '')}"></label>
          <label class="campo"><span>EAN</span>
            <input name="ean" value="${ui.esc(avaria?.ean || '')}"></label>
        </div>
        <label class="campo"><span>Fornecedor (código, CNPJ/CPF ou nome)</span>
          <input name="fornecedor_busca" list="lista-fornecedores" autocomplete="off"
            placeholder="Digite para buscar"
            value="${ui.esc(fornecedor
              ? [fornecedor.codigo, fornecedor.nome].filter(Boolean).join(' - ') : '')}">
          <datalist id="lista-fornecedores"></datalist></label>
        <div class="grade grade-3">
          <label class="campo"><span>Valor Unitário (R$) *</span>
            <input name="valor_unitario" inputmode="decimal" required
              value="${avaria ? ui.num(avaria.valor_unitario, 2) : ''}"></label>
          <label class="campo"><span>Quantidade *</span>
            <input name="quantidade" inputmode="decimal" required
              value="${avaria ? ui.num(avaria.quantidade, 3).replace(/,?0+$/, '') : ''}"></label>
          <label class="campo"><span>Valor Total (R$)</span>
            <input name="valor_total" readonly tabindex="-1"
              value="${avaria ? ui.num(avaria.valor_total, 2) : ''}"></label>
        </div>
        <label class="campo"><span>Nº Avaria</span>
          <input name="numero_avaria" value="${ui.esc(avaria?.numero_avaria || '')}"></label>
        <div class="linha-acoes" style="justify-content:flex-end;margin-top:14px">
          <button type="button" class="botao-pequeno" id="cancelar">Cancelar</button>
          <button type="submit" class="botao-primario">${editando ? 'Salvar' : 'Adicionar'}</button>
        </div>
      </form>`,
    });

    const form = corpo.querySelector('#form-avaria');
    const infoProduto = corpo.querySelector('#produto-info');
    const campoDescricao = form.elements.descricao;
    const campoEan = form.elements.ean;

    function mostrarProduto() {
      infoProduto.innerHTML = produto
        ? `<b>${ui.esc(produto.sku)}</b> — ${ui.esc(produto.descricao)}`
          + `${produto.categoria ? ` · ${ui.esc(produto.categoria)}` : ''}`
        : 'Produto não localizado no cadastro — será gravado com o SKU/EAN e a descrição informados.';
    }
    if (editando) mostrarProduto();

    async function buscarProduto() {
      const termo = form.elements.codigo_produto.value.trim();
      if (!termo) return;
      infoProduto.textContent = 'Buscando produto…';
      try {
        let { data } = await sb.from('produtos')
          .select('id, sku, ean, descricao, categoria_id')
          .eq('sku', termo).maybeSingle();
        if (!data) {
          ({ data } = await sb.from('produtos')
            .select('id, sku, ean, descricao, categoria_id')
            .eq('ean', termo).maybeSingle());
        }
        if (!data) {
          produto = null;
          mostrarProduto();
          return;
        }
        let categoria = null;
        if (data.categoria_id) {
          const { data: cat } = await sb.from('arm_categorias')
            .select('descricao').eq('id', data.categoria_id).maybeSingle();
          categoria = cat?.descricao || null;
        }
        produto = { ...data, categoria };
        campoDescricao.value = data.descricao || '';
        campoEan.value = data.ean || '';
        mostrarProduto();
      } catch (erro) {
        infoProduto.innerHTML = `<span style="color:#b3261e">${ui.esc(traduzErro(erro))}</span>`;
      }
    }
    corpo.querySelector('#buscar-produto').addEventListener('click', buscarProduto);
    form.elements.codigo_produto.addEventListener('change', buscarProduto);

    // fornecedor: sugestões enquanto digita
    const campoFornecedor = form.elements.fornecedor_busca;
    const listaFornecedores = corpo.querySelector('#lista-fornecedores');
    let temporizadorFornecedor = null;
    campoFornecedor.addEventListener('input', () => {
      const escolhido = fornecedoresSugeridos.get(campoFornecedor.value);
      if (escolhido) { fornecedor = escolhido; return; }
      fornecedor = null;
      clearTimeout(temporizadorFornecedor);
      temporizadorFornecedor = setTimeout(async () => {
        const termo = limparTermo(campoFornecedor.value);
        if (termo.length < 2) return;
        const digitos = termo.replace(/\D/g, '');
        let q = sb.from('fornecedores')
          .select('id, razao_social, nome_fantasia, cnpj_cpf, codigo_fornecedor')
          .limit(15);
        q = digitos && digitos === termo.replace(/[.\-/]/g, '')
          ? q.or(`codigo_fornecedor.eq.${digitos},cnpj_cpf.ilike.%${digitos}%`)
          : q.or(`razao_social.ilike.%${termo}%,nome_fantasia.ilike.%${termo}%`);
        const { data } = await q;
        fornecedoresSugeridos.clear();
        listaFornecedores.innerHTML = (data || []).map((f) => {
          const nome = f.nome_fantasia || f.razao_social || '';
          const rotulo = [f.codigo_fornecedor, nome].filter(Boolean).join(' - ');
          fornecedoresSugeridos.set(rotulo, {
            id: f.id, codigo: f.codigo_fornecedor || '', nome,
          });
          return `<option value="${ui.esc(rotulo)}"></option>`;
        }).join('');
      }, 300);
    });

    // valor total automático
    const recalcular = () => {
      const unit = numero(form.elements.valor_unitario.value);
      const qtd = numero(form.elements.quantidade.value);
      form.elements.valor_total.value = unit !== null && qtd !== null
        ? ui.num(unit * qtd, 2) : '';
    };
    form.elements.valor_unitario.addEventListener('input', recalcular);
    form.elements.quantidade.addEventListener('input', recalcular);
    recalcular();

    corpo.querySelector('#cancelar').addEventListener('click', fechar);
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const codigoProduto = form.elements.codigo_produto.value.trim();
      const valorUnitario = numero(form.elements.valor_unitario.value);
      const quantidade = numero(form.elements.quantidade.value);
      if (!form.elements.loja_id.value) return ui.toast('Selecione a loja.', 'erro');
      if (!codigoProduto) return ui.toast('Informe o SKU ou EAN do produto.', 'erro');
      if (valorUnitario === null || valorUnitario < 0) {
        return ui.toast('Informe um valor unitário válido.', 'erro');
      }
      if (quantidade === null || quantidade <= 0) {
        return ui.toast('Informe uma quantidade válida.', 'erro');
      }
      if (!produto) await buscarProduto();

      const dados = {
        loja_id: form.elements.loja_id.value,
        produto_id: produto?.id || null,
        sku: produto?.sku || codigoProduto,
        ean: campoEan.value.trim() || produto?.ean || null,
        descricao: campoDescricao.value.trim() || produto?.descricao || null,
        fornecedor_id: fornecedor?.id || null,
        cod_fornecedor: fornecedor?.codigo || null,
        fornecedor: fornecedor?.nome || campoFornecedor.value.trim() || null,
        categoria: produto?.categoria || null,
        valor_unitario: valorUnitario,
        quantidade,
        valor_total: Math.round(valorUnitario * quantidade * 100) / 100,
        numero_avaria: form.elements.numero_avaria.value.trim() || null,
        data: form.elements.data.value || hojeISO(),
      };
      if (!editando) dados.criado_por = ctx.perfil?.id || null;

      const botao = form.querySelector('[type=submit]');
      botao.disabled = true;
      try {
        if (editando) await atualizar('avarias', avaria.id, dados);
        else await criar('avarias', dados);
        ui.toast(editando ? 'Avaria atualizada.' : 'Avaria adicionada.');
        fechar();
        carregar(true);
      } catch (erro) {
        botao.disabled = false;
        ui.toast(erro.message, 'erro');
      }
    });
  }

  // ------------------------------------------------------------ exportar
  async function buscarTodasFiltradas() {
    const todas = [];
    for (;;) {
      const { data, error } = await montarQuery()
        .range(todas.length, todas.length + 999);
      if (error) throw new Error(traduzErro(error));
      todas.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
    return todas;
  }

  async function exportar() {
    const botao = raiz.querySelector('#exportar');
    botao.disabled = true;
    try {
      const linhas = await buscarTodasFiltradas();
      if (!linhas.length) return ui.toast('Nenhuma avaria para exportar.', 'erro');
      const XLSX = await import('../xlsx.full.min.js?v=20261220a');
      const cabecalho = ['Loja', 'SKU', 'EAN', 'Descrição', 'Fornecedor',
        'Cód. Fornecedor', 'Valor Unitário', 'Quantidade', 'Valor Total',
        'Nº Avaria', 'Data'];
      const dados = linhas.map((a) => [
        nomeLoja.get(a.loja_id) || '', a.sku || '', a.ean || '',
        a.descricao || '', a.fornecedor || '', a.cod_fornecedor || '',
        Number(a.valor_unitario) || 0, Number(a.quantidade) || 0,
        Number(a.valor_total) || 0, a.numero_avaria || '',
        a.data ? ui.dataBR(a.data) : '',
      ]);
      const planilha = XLSX.utils.aoa_to_sheet([cabecalho, ...dados]);
      const livro = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(livro, planilha, 'Avarias');
      XLSX.writeFile(livro, `controle-avarias-${hojeISO()}.xlsx`);
      ui.toast(`${ui.num(linhas.length, 0)} avaria(s) exportada(s).`);
    } catch (erro) {
      ui.toast(`Erro ao exportar: ${erro.message}`, 'erro');
    } finally {
      botao.disabled = false;
    }
  }

  // ------------------------------------------------------------ relatório
  const CORES_RELATORIO = ['#2563eb', '#7c3aed', '#0891b2', '#d97706'];
  const qtdRelatorio = (v) => ui.num(v, 3).replace(/,?0+$/, '');

  function agruparRelatorio(linhas, chaveFn, rotuloVazio) {
    const mapa = new Map();
    for (const a of linhas) {
      const chave = chaveFn(a) || rotuloVazio;
      const grupo = mapa.get(chave)
        || { rotulo: chave, registros: 0, quantidade: 0, valor: 0 };
      grupo.registros += 1;
      grupo.quantidade += Number(a.quantidade) || 0;
      grupo.valor += Number(a.valor_total) || 0;
      mapa.set(chave, grupo);
    }
    return [...mapa.values()].sort((x, y) => y.valor - x.valor);
  }

  function gerarHtmlRelatorio(linhas) {
    const totalRegistros = linhas.length;
    const totalValor = linhas.reduce((s, a) => s + (Number(a.valor_total) || 0), 0);
    const totalQtd = linhas.reduce((s, a) => s + (Number(a.quantidade) || 0), 0);
    const lojasComAvaria = new Set(linhas.map((a) => a.loja_id).filter(Boolean)).size;
    const posicao = linhas.reduce(
      (max, a) => (a.data && a.data > max ? a.data : max), '');
    const pct = (valor) => (totalValor > 0 ? (valor / totalValor) * 100 : 0);

    const porLoja = agruparRelatorio(
      linhas, (a) => nomeLoja.get(a.loja_id), 'Sem estabelecimento');
    const porFornecedor = agruparRelatorio(
      linhas,
      (a) => [a.cod_fornecedor, a.fornecedor].filter(Boolean).join(' - '),
      'Sem fornecedor');
    const porCategoria = agruparRelatorio(
      linhas, (a) => a.categoria, 'SEM CATEGORIA');

    // Título: acrescenta código e nome quando a pesquisa/resultados são de
    // um único fornecedor; se a busca textual alcançar vários, usa o termo.
    const fornecedoresUnicos = new Map();
    for (const a of linhas) {
      const codigo = String(a.cod_fornecedor || '').trim();
      const nome = String(a.fornecedor || '').trim();
      fornecedoresUnicos.set(`${codigo}||${nome}`, { codigo, nome });
    }
    const termosFornecedor = [termoCodFornecedor, termoFornecedor]
      .map((t) => t.trim()).filter(Boolean);
    let sufixoTitulo = '';
    const listaFornecedores = [...fornecedoresUnicos.values()]
      .filter((f) => f.codigo || f.nome);
    // Pesquisa por código: código exato manda no título (o ilike pode
    // alcançar códigos parecidos, ex.: 249 também casa 1249).
    const codigoPesquisado = termoCodFornecedor.trim();
    const exato = codigoPesquisado
      ? listaFornecedores.find((f) => f.codigo === codigoPesquisado)
      : null;
    const escolhido = exato
      || (listaFornecedores.length === 1 ? listaFornecedores[0] : null);
    if (escolhido) {
      const rotulo = [escolhido.codigo, escolhido.nome]
        .filter(Boolean).join(' - ');
      if (rotulo) sufixoTitulo = ` — ${rotulo}`;
    } else if (termosFornecedor.length && listaFornecedores.length) {
      // Vários fornecedores na pesquisa: código e nome de cada um (até 3).
      const rotulos = listaFornecedores.slice(0, 3)
        .map((f) => [f.codigo, f.nome].filter(Boolean).join(' - '));
      sufixoTitulo = ` — ${rotulos.join(' · ')}`
        + (listaFornecedores.length > 3
          ? ` · +${listaFornecedores.length - 3} fornecedor(es)` : '');
    }
    const titulo = `Controle de Avarias${sufixoTitulo}`;
    const unicoFornecedor = !!escolhido;

    const filtros = [];
    if (lojaId) filtros.push(nomeLoja.get(lojaId) || 'loja selecionada');
    if (termoCodigo.trim()) filtros.push(`SKU/EAN "${termoCodigo.trim()}"`);
    if (termoDescricao.trim()) filtros.push(`descrição "${termoDescricao.trim()}"`);
    if (termoCodFornecedor.trim()) {
      filtros.push(`código do fornecedor "${termoCodFornecedor.trim()}"`);
    }
    if (termoFornecedor.trim()) {
      filtros.push(`fornecedor "${termoFornecedor.trim()}"`);
    }
    const resumoFiltros = filtros.length ? filtros.join(' · ') : 'todas as avarias';
    const subtitulo = `Claeck Supermercados · ${resumoFiltros}`
      + ` · posição de ${ui.dataBR(posicao)} · gerado em ${ui.dataBR(hojeISO())}`;

    const kpis = [
      ['Avarias registradas', ui.num(totalRegistros, 0), 'registros lançados', ''],
      ['Quantidade total', qtdRelatorio(totalQtd), 'unidades avariadas', ''],
      ['Valor total', moeda(totalValor), 'soma das avarias', 'hl'],
      ['Lojas com avaria', ui.num(lojasComAvaria, 0), 'estabelecimentos com registro', ''],
      ['Valor médio por registro',
        moeda(totalRegistros ? totalValor / totalRegistros : 0),
        'ticket médio da avaria', ''],
      ['Custo médio por unidade', moeda(totalQtd ? totalValor / totalQtd : 0),
        'valor ÷ quantidade', ''],
    ];

    const R = 15.915;
    let desloc = 0;
    const segmentos = porLoja.map((l, i) => {
      const p = pct(l.valor);
      const traco = Math.max(p - 0.4, 0);
      const segmento = `<circle cx="21" cy="21" r="${R}" fill="none"
        stroke="${CORES_RELATORIO[i % CORES_RELATORIO.length]}" stroke-width="6"
        stroke-dasharray="${traco} ${100 - traco}"
        stroke-dashoffset="${25 - desloc}">
        <title>${ui.esc(l.rotulo)}: ${ui.esc(ui.pct(p))}</title></circle>`;
      desloc += p;
      return segmento;
    }).join('');
    const rosca = `
      <svg width="200" height="200" viewBox="0 0 42 42" role="img"
           aria-label="Participação de cada loja no valor das avarias">
        <circle cx="21" cy="21" r="${R}" fill="none" stroke="#e8edf5" stroke-width="6"/>
        ${segmentos}
        <text x="21" y="20.5" text-anchor="middle" font-size="3.6" font-weight="700"
              fill="#0f1b2d">${ui.esc(moeda(totalValor))}</text>
        <text x="21" y="25" text-anchor="middle" font-size="2.2" fill="#64748b">valor total</text>
      </svg>
      <div class="legend">
        ${porLoja.map((l, i) => `<div>
          <i style="background:${CORES_RELATORIO[i % CORES_RELATORIO.length]}"></i>
          ${ui.esc(l.rotulo)}<b>${ui.esc(ui.pct(pct(l.valor)))}</b></div>`).join('')}
      </div>`;

    const maxLoja = Math.max(...porLoja.map((l) => l.valor), 0);
    const tabelaLojas = `
      <div class="scroll"><table>
        <thead><tr>
          <th>Estabelecimento</th><th>Avarias</th><th>Quantidade</th>
          <th>% valor</th><th>Valor</th><th></th>
        </tr></thead>
        <tbody>
          ${porLoja.map((l) => `<tr>
            <td>${ui.esc(l.rotulo)}</td>
            <td>${ui.esc(ui.num(l.registros, 0))}</td>
            <td>${ui.esc(qtdRelatorio(l.quantidade))}</td>
            <td>${ui.esc(ui.pct(pct(l.valor)))}</td>
            <td>${ui.esc(moeda(l.valor))}</td>
            <td style="width:140px"><div class="bar"><i style="width:${
              maxLoja > 0 ? Math.max(2, (l.valor / maxLoja) * 100) : 0}%"></i></div></td>
          </tr>`).join('')}
        </tbody>
        <tfoot><tr>
          <td>Total</td>
          <td>${ui.esc(ui.num(totalRegistros, 0))}</td>
          <td>${ui.esc(qtdRelatorio(totalQtd))}</td>
          <td>100,00%</td>
          <td>${ui.esc(moeda(totalValor))}</td>
          <td></td>
        </tr></tfoot>
      </table></div>`;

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
        topCategorias.length === 1
          ? `A maior categoria (${nomes(topCategorias)}) soma `
            + `${ui.pct(pct(somaTopCategorias))} do valor perdido.`
          : `As ${topCategorias.length} maiores categorias (${nomes(topCategorias)}) `
            + `somam ${ui.pct(pct(somaTopCategorias))} do valor perdido.`],
      ['▦', 'Concentração por fornecedor',
        topFornecedores.length === 1
          ? `${nomes(topFornecedores)} responde por `
            + `${ui.pct(pct(somaTopFornecedores))} do valor total. `
            + 'Boa base para negociar trocas e bonificações.'
          : `${nomes(topFornecedores)} respondem por `
            + `${ui.pct(pct(somaTopFornecedores))} do valor total. `
            + 'Boa base para negociar trocas e bonificações.'],
      ['▤', 'Loja em destaque',
        `${lojaMaiorValor.rotulo} lidera em valor (${moeda(lojaMaiorValor.valor)}). `
        + `Já ${lojaMaiorMedia.rotulo} tem a maior avaria média por registro: `
        + `${moeda(lojaMaiorMedia.valor / lojaMaiorMedia.registros)}.`],
      ['⚠', 'Categoria de maior ticket',
        `${categoriaMaiorTicket.rotulo} tem a avaria mais cara por registro `
        + `(${moeda(categoriaMaiorTicket.valor / categoriaMaiorTicket.registros)}), `
        + `com ${ui.num(categoriaMaiorTicket.registros, 0)} `
        + `${categoriaMaiorTicket.registros === 1 ? 'ocorrência' : 'ocorrências'}.`],
    ];

    // Produtos ordenados por fornecedor e, dentro dele, data mais recente.
    const produtos = [...linhas].sort((a, b) => {
      const fornA = [a.cod_fornecedor, a.fornecedor].filter(Boolean).join(' - ');
      const fornB = [b.cod_fornecedor, b.fornecedor].filter(Boolean).join(' - ');
      return fornA.localeCompare(fornB, 'pt-BR', { sensitivity: 'base' })
        || String(b.data || '').localeCompare(String(a.data || ''))
        || String(a.descricao || '').localeCompare(
          String(b.descricao || ''), 'pt-BR', { sensitivity: 'base' });
    });

    return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${ui.esc(titulo)}</title>
<style>
:root{--bg:#f3f5f9;--card:#fff;--ink:#0f1b2d;--mut:#64748b;--line:#e5e9f0;
--acc:#2563eb;--acc2:#7c3aed;--track:#e8edf5;--shadow:0 1px 3px rgba(15,27,45,.08)}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);
font:14px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;
-webkit-print-color-adjust:exact;print-color-adjust:exact}
.wrap{max-width:1240px;margin:0 auto;padding:20px 16px 40px}
header{display:flex;flex-wrap:wrap;gap:12px;align-items:center;
justify-content:space-between;margin-bottom:20px}
h1{margin:0;font-size:24px;letter-spacing:-.02em}
h1 small{display:block;font-size:13px;font-weight:500;color:var(--mut);
letter-spacing:0;margin-top:2px}
.btn{background:var(--card);color:var(--ink);border:1px solid var(--line);
border-radius:10px;padding:8px 14px;font:inherit;cursor:pointer;box-shadow:var(--shadow)}
.grid{display:grid;gap:14px}
.kpis{grid-template-columns:repeat(auto-fit,minmax(170px,1fr));margin-bottom:14px}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;
padding:18px;box-shadow:var(--shadow)}
.kpi .l{font-size:11px;font-weight:700;letter-spacing:.08em;color:var(--mut);
text-transform:uppercase}
.kpi .v{font-size:26px;font-weight:750;letter-spacing:-.02em;margin:4px 0 2px}
.kpi .s{font-size:12px;color:var(--mut)}
.kpi.hl{background:linear-gradient(135deg,var(--acc),var(--acc2));color:#fff;border:0}
.kpi.hl .l,.kpi.hl .s{color:rgba(255,255,255,.8)}
h2{margin:0 0 14px;font-size:16px}
h2 span{font-weight:500;color:var(--mut);font-size:12px;margin-left:6px}
.two{grid-template-columns:minmax(260px,360px) 1fr;margin-bottom:14px}
.ins{grid-template-columns:repeat(auto-fit,minmax(260px,1fr));margin-bottom:14px}
@media(max-width:760px){.two{grid-template-columns:1fr}}
.donut{display:flex;flex-direction:column;align-items:center;gap:14px}
.legend{width:100%;display:grid;gap:6px}
.legend div{display:flex;align-items:center;gap:8px;font-size:13px}
.legend i{width:10px;height:10px;border-radius:3px;flex:none}
.legend b{margin-left:auto}
.scroll{overflow-x:auto}
table{width:100%;border-collapse:collapse;min-width:620px}
th{font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:var(--mut);
text-align:right;padding:8px 10px;border-bottom:1px solid var(--line);font-weight:700}
td{padding:11px 10px;border-bottom:1px solid var(--line);text-align:right;
font-variant-numeric:tabular-nums}
th:first-child,td:first-child{text-align:left}
tr:last-child td{border-bottom:0}
tfoot td{font-weight:700}
.bar{height:8px;border-radius:99px;background:var(--track);overflow:hidden;min-width:90px}
.bar i{display:block;height:100%;border-radius:99px;
background:linear-gradient(90deg,var(--acc),var(--acc2))}
.insight{display:flex;gap:12px}
.insight .ic{font-size:22px}
.insight p{margin:2px 0 0;color:var(--mut);font-size:13px}
.insight strong{font-size:14px}
.produtos table{min-width:1080px;font-size:12.5px}
.produtos th,.produtos td{text-align:left;padding:8px}
.produtos th.num,.produtos td.num{text-align:right;white-space:nowrap}
.foot{color:var(--mut);font-size:12px;text-align:center;margin-top:20px}
@page{size:A4 landscape;margin:10mm}
@media print{
body{background:#fff;font-size:12px}
.wrap{max-width:none;padding:0}
.no-print{display:none!important}
.card{box-shadow:none;break-inside:avoid}
.produtos{break-inside:auto}
.kpis{grid-template-columns:repeat(6,1fr)}
.kpi .v{font-size:19px}
.two{grid-template-columns:300px 1fr}
.ins{grid-template-columns:repeat(4,1fr)}
.scroll{overflow:visible}
table{min-width:0}
.produtos table{min-width:0;font-size:10.5px}
.produtos th,.produtos td{padding:5px 6px}
thead{display:table-header-group}
tr{break-inside:avoid}
}
</style>
</head>
<body>
<div class="wrap">
<header>
<h1>${ui.esc(titulo)}<small>${ui.esc(subtitulo)}</small></h1>
<button class="btn no-print" type="button" onclick="window.print()">Imprimir / salvar PDF</button>
</header>

<section class="grid kpis">
${kpis.map((k) => `<div class="card kpi ${ui.esc(k[3])}">
<div class="l">${ui.esc(k[0])}</div>
<div class="v">${ui.esc(k[1])}</div>
<div class="s">${ui.esc(k[2])}</div>
</div>`).join('')}
</section>

<section class="grid two">
<div class="card"><h2>Valor por loja</h2><div class="donut">${rosca}</div></div>
<div class="card"><h2>Resultado por estabelecimento</h2>${tabelaLojas}</div>
</section>

<section class="grid ins">
${insights.map((i) => `<div class="card insight">
<div class="ic" aria-hidden="true">${ui.esc(i[0])}</div>
<div><strong>${ui.esc(i[1])}</strong><p>${ui.esc(i[2])}</p></div>
</div>`).join('')}
</section>

<section class="card produtos">
<h2>Produtos <span>${ui.esc(ui.num(totalRegistros, 0))} registro(s)</span></h2>
<div class="scroll"><table>
<thead><tr>
<th>SKU</th><th>EAN</th><th>Descrição do Produto</th><th>Loja</th>
${unicoFornecedor ? '' : '<th>Fornecedor</th>'}<th class="num">Valor Unitário</th>
<th class="num">Quantidade</th><th class="num">Valor Total</th>
</tr></thead>
<tbody>
${produtos.map((a) => `<tr>
<td>${ui.esc(a.sku || '—')}</td>
<td>${ui.esc(a.ean || '—')}</td>
<td>${ui.esc(a.descricao || '—')}</td>
<td>${ui.esc(nomeLoja.get(a.loja_id) || '—')}</td>
${unicoFornecedor ? '' : `<td>${ui.esc([a.cod_fornecedor, a.fornecedor].filter(Boolean).join(' - ') || '—')}</td>`}
<td class="num">${ui.esc(moeda(a.valor_unitario))}</td>
<td class="num">${ui.esc(qtdRelatorio(a.quantidade))}</td>
<td class="num">${ui.esc(moeda(a.valor_total))}</td>
</tr>`).join('')}
</tbody>
<tfoot><tr>
<td colspan="${unicoFornecedor ? 5 : 6}">Total (${ui.esc(ui.num(totalRegistros, 0))} registro(s))</td>
<td class="num">${ui.esc(qtdRelatorio(totalQtd))}</td>
<td class="num">${ui.esc(moeda(totalValor))}</td>
</tr></tfoot>
</table></div>
</section>

<p class="foot">Valores em R$ · relatório gerado a partir dos filtros da pesquisa ·
desenvolvido para JMarySystems</p>
</div>
</body>
</html>`;
  }

  // -------------------------------- publicação no repositório temporário
  function base64UTF8(texto) {
    const bytes = new TextEncoder().encode(texto);
    let binario = '';
    const bloco = 8192;
    for (let i = 0; i < bytes.length; i += bloco) {
      binario += String.fromCharCode.apply(null, bytes.subarray(i, i + bloco));
    }
    return btoa(binario);
  }

  function carimboData() {
    const agora = new Date();
    const dois = (n) => String(n).padStart(2, '0');
    return `${agora.getFullYear()}${dois(agora.getMonth() + 1)}${dois(agora.getDate())}`
      + `-${dois(agora.getHours())}${dois(agora.getMinutes())}${dois(agora.getSeconds())}`;
  }

  async function publicarTemporario(html, prefixo) {
    const { data, error } = await sb.from('config_publicacao')
      .select('github_token').eq('id', 1).maybeSingle();
    if (error || !data?.github_token) {
      throw new Error('Token de publicação não configurado.');
    }
    const nome = `${prefixo}-${carimboData()}.html`;
    const resposta = await fetch(
      `https://api.github.com/repos/jmarysystems/temporario/contents/${nome}`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${data.github_token}`,
          Accept: 'application/vnd.github+json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: `Relatório ${nome}`,
          content: base64UTF8(html),
        }),
      });
    if (!resposta.ok) {
      const erro = await resposta.json().catch(() => ({}));
      throw new Error(erro.message || `GitHub ${resposta.status}`);
    }
    return `https://www.jmarysystems.com.br/temporario/${nome}`;
  }

  async function esperarPublicacao(url) {
    const limite = Date.now() + 180000;
    while (Date.now() < limite) {
      try {
        const resposta = await fetch(`${url}?v=${Date.now()}`,
          { cache: 'no-store' });
        if (resposta.ok) return true;
      } catch { /* ainda publicando */ }
      await new Promise((ok) => { setTimeout(ok, 5000); });
    }
    return false;
  }

  async function gerarRelatorio() {
    const botao = raiz.querySelector('#gerar-relatorio');
    // Lê os campos na hora do clique (sem esperar o debounce da pesquisa).
    lojaId = raiz.querySelector('#filtro-loja').value;
    termoCodigo = raiz.querySelector('#filtro-codigo').value.trim();
    termoDescricao = raiz.querySelector('#filtro-descricao').value.trim();
    termoCodFornecedor = raiz.querySelector('#filtro-cod-fornecedor').value.trim();
    termoFornecedor = raiz.querySelector('#filtro-fornecedor').value.trim();

    // Abre a aba já no clique para o navegador não bloquear após a busca.
    const janela = window.open('', '_blank');
    if (janela) {
      try {
        janela.document.title = 'Gerando relatório…';
        janela.document.body.textContent = 'Gerando relatório…';
      } catch { /* a aba será redirecionada para o Blob ao final */ }
    }

    const textoOriginal = botao.textContent;
    botao.disabled = true;
    botao.textContent = 'Gerando relatório…';
    try {
      const linhas = await buscarTodasFiltradas();
      if (!linhas.length) {
        janela?.close();
        return ui.toast('Nenhuma avaria para gerar relatório', 'erro');
      }
      botao.textContent = 'Publicando relatório…';
      const url = await publicarTemporario(
        gerarHtmlRelatorio(linhas), 'controle-avarias');
      botao.textContent = 'Aguardando publicação…';
      await esperarPublicacao(url);
      if (janela && !janela.closed) janela.location.href = url;
      else if (!window.open(url, '_blank')) {
        ui.toast(`Relatório publicado: ${url}`, 'ok');
      }
    } catch (erro) {
      janela?.close();
      ui.toast(`Erro ao gerar relatório: ${erro.message}`, 'erro');
    } finally {
      botao.disabled = false;
      botao.textContent = textoOriginal;
    }
  }

  // ------------------------------------------------------------ importar
  const normalizar = (s) => String(s || '').normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

  const COLUNAS = {
    loja: ['loja', 'estabelecimento'],
    sku: ['sku', 'codigo', 'codigoproduto', 'codproduto'],
    ean: ['ean', 'codigobarras', 'gtin'],
    descricao: ['descricao', 'descricaoproduto', 'produto'],
    fornecedor: ['fornecedor', 'descricaofornecedor', 'nomefornecedor'],
    codFornecedor: ['codfornecedor', 'codigofornecedor', 'cnpjfornecedor', 'cnpj'],
    valorUnitario: ['valorunitario', 'valorun', 'custo', 'valorcusto', 'preco'],
    quantidade: ['quantidade', 'qtd', 'qtde'],
    numeroAvaria: ['numeroavaria', 'navaria', 'avaria', 'numero'],
    data: ['data', 'dataavaria', 'dataentrada'],
  };

  function mapearLinha(linha) {
    const porChave = {};
    for (const [chave, valor] of Object.entries(linha)) {
      porChave[normalizar(chave)] = valor;
    }
    const saida = {};
    for (const [campo, aliases] of Object.entries(COLUNAS)) {
      for (const alias of aliases) {
        if (porChave[alias] !== undefined && porChave[alias] !== '') {
          saida[campo] = porChave[alias];
          break;
        }
      }
    }
    return saida;
  }

  function resolverLoja(valor) {
    if (valor === undefined || valor === '') return null;
    const texto = String(valor).trim();
    const numeroLoja = texto.match(/^(?:loja\s*)?0*([1-9]\d*)$/i)?.[1];
    if (numeroLoja) {
      return lojas.find((l) => new RegExp(`LOJA\\s*0*${numeroLoja}\\b`, 'i').test(l.nome)) || null;
    }
    const alvoNome = normalizar(texto);
    return lojas.find((l) => normalizar(l.nome).includes(alvoNome)
      || alvoNome.includes(normalizar(l.nome.replace(/^LOJA\s*\d+\s*-\s*/i, '')))) || null;
  }

  function resolverData(valor) {
    if (!valor) return hojeISO();
    if (valor instanceof Date && !Number.isNaN(valor.getTime())) {
      const p = (n) => String(n).padStart(2, '0');
      return `${valor.getFullYear()}-${p(valor.getMonth() + 1)}-${p(valor.getDate())}`;
    }
    if (typeof valor === 'number') { // serial do Excel
      const d = new Date(Math.round((valor - 25569) * 86400 * 1000));
      return Number.isNaN(d.getTime()) ? hojeISO() : d.toISOString().slice(0, 10);
    }
    const s = String(valor).trim();
    const br = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (br) return `${br[3]}-${br[2].padStart(2, '0')}-${br[1].padStart(2, '0')}`;
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    return hojeISO();
  }

  async function importar(arquivo) {
    const XLSX = await import('../xlsx.full.min.js?v=20261220a');
    const buffer = await arquivo.arrayBuffer();
    const livro = XLSX.read(buffer, { type: 'array', cellDates: true });
    const primeira = livro.Sheets[livro.SheetNames[0]];
    const linhasBrutas = XLSX.utils.sheet_to_json(primeira, { defval: '', raw: true });
    if (!linhasBrutas.length) return ui.toast('Planilha vazia.', 'erro');

    const linhas = linhasBrutas.map(mapearLinha);

    // resolve produtos por SKU/EAN em lote
    const skus = [...new Set(linhas.map((l) => String(l.sku || '').trim()).filter(Boolean))];
    const eans = [...new Set(linhas.map((l) => String(l.ean || '').trim()).filter(Boolean))];
    const produtoPorSku = new Map();
    const produtoPorEan = new Map();
    const buscarProdutos = async (campo, valores, mapa) => {
      for (let i = 0; i < valores.length; i += 200) {
        const { data } = await sb.from('produtos')
          .select('id, sku, ean, descricao, categoria_id')
          .in(campo, valores.slice(i, i + 200));
        for (const p of data || []) mapa.set(String(p[campo]), p);
      }
    };
    await buscarProdutos('sku', skus, produtoPorSku);
    await buscarProdutos('ean', eans, produtoPorEan);

    const categorias = await listar('arm_categorias');
    const nomeCategoria = new Map(categorias.map((c) => [c.id, c.descricao]));

    const registros = [];
    let ignoradas = 0;
    let semCadastro = 0;
    for (const l of linhas) {
      const loja = resolverLoja(l.loja);
      const valorUnitario = numero(l.valorUnitario);
      const quantidade = numero(l.quantidade);
      const sku = String(l.sku || '').trim();
      const ean = String(l.ean || '').trim();
      if (!loja || (!sku && !ean) || valorUnitario === null
        || quantidade === null || quantidade <= 0) {
        ignoradas += 1;
        continue;
      }
      const produto = produtoPorSku.get(sku) || produtoPorEan.get(ean) || null;
      if (!produto) semCadastro += 1;
      registros.push({
        loja_id: loja.id,
        produto_id: produto?.id || null,
        sku: produto?.sku || sku || null,
        ean: produto?.ean || ean || null,
        descricao: String(l.descricao || '').trim() || produto?.descricao || null,
        fornecedor_id: null,
        cod_fornecedor: String(l.codFornecedor || '').trim() || null,
        fornecedor: String(l.fornecedor || '').trim() || null,
        categoria: produto ? nomeCategoria.get(produto.categoria_id) || null : null,
        valor_unitario: valorUnitario,
        quantidade,
        valor_total: Math.round(valorUnitario * quantidade * 100) / 100,
        numero_avaria: String(l.numeroAvaria || '').trim() || null,
        data: resolverData(l.data),
        criado_por: ctx.perfil?.id || null,
      });
    }

    if (!registros.length) {
      return ui.toast(`Nenhuma linha válida para importar `
        + `(${ignoradas} ignorada(s)). Confira as colunas da planilha.`, 'erro');
    }

    const totalValor = registros.reduce((s, r) => s + r.valor_total, 0);
    if (!confirm(`Importar ${registros.length} avaria(s) (${moeda(totalValor)})?\n`
      + `${semCadastro} produto(s) sem cadastro serão gravados com os dados da planilha.\n`
      + `${ignoradas} linha(s) inválida(s) serão ignoradas.`)) return;

    let inseridas = 0;
    let erros = 0;
    for (let i = 0; i < registros.length; i += 500) {
      const lote = registros.slice(i, i + 500);
      const { error } = await sb.from('avarias').insert(lote);
      if (error) {
        erros += lote.length;
        ui.toast(`Erro ao importar lote: ${traduzErro(error)}`, 'erro');
      } else {
        inseridas += lote.length;
      }
    }
    ui.toast(`Importação concluída: ${inseridas} inserida(s), `
      + `${ignoradas} ignorada(s), ${semCadastro} sem cadastro`
      + `${erros ? `, ${erros} com erro` : ''}.`, erros ? 'erro' : 'ok');
    carregar(true);
  }

  // ------------------------------------------------------------ filtros
  let temporizador = null;
  const aoDigitar = (campo, aplicar) => {
    campo.addEventListener('input', () => {
      clearTimeout(temporizador);
      temporizador = setTimeout(() => { aplicar(campo.value.trim()); carregar(true); }, 250);
    });
  };
  raiz.querySelector('#filtro-loja').addEventListener('change', (ev) => {
    lojaId = ev.target.value;
    carregar(true);
  });
  aoDigitar(raiz.querySelector('#filtro-codigo'), (v) => { termoCodigo = v; });
  aoDigitar(raiz.querySelector('#filtro-descricao'), (v) => { termoDescricao = v; });
  aoDigitar(raiz.querySelector('#filtro-cod-fornecedor'), (v) => { termoCodFornecedor = v; });
  aoDigitar(raiz.querySelector('#filtro-fornecedor'), (v) => { termoFornecedor = v; });

  raiz.querySelector('#exportar').addEventListener('click', exportar);
  raiz.querySelector('#gerar-relatorio').addEventListener('click', gerarRelatorio);
  raiz.querySelector('#adicionar')?.addEventListener('click', () => abrirFormulario());
  const campoArquivo = raiz.querySelector('#arquivo');
  raiz.querySelector('#importar')?.addEventListener('click', () => campoArquivo.click());
  campoArquivo.addEventListener('change', async () => {
    const arquivo = campoArquivo.files?.[0];
    campoArquivo.value = '';
    if (!arquivo) return;
    try {
      await importar(arquivo);
    } catch (erro) {
      ui.toast(`Erro ao importar: ${erro.message}`, 'erro');
    }
  });

  await carregar(true);
}

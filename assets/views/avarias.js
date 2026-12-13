// Controle de Avarias: pesquisa, cadastro, importação e exportação.
// Tabela: avarias (loja_id, produto_id, sku, ean, descricao, fornecedor_id,
// cod_fornecedor, fornecedor, categoria, valor_unitario, quantidade,
// valor_total, numero_avaria, data).
import { sb, listar, criar, atualizar, excluir, traduzErro } from '../api.js?v=20261212a';
import * as ui from '../ui.js?v=20261212a';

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
        </div>
      </div>
      <input type="file" id="arquivo" accept=".xlsx,.xls,.csv" hidden>
      <div id="tabela"><div class="carregando">Carregando…</div></div>
      <div id="mais" style="margin-top:12px"></div>
    </div>`;

  const alvo = raiz.querySelector('#tabela');
  const resumo = raiz.querySelector('#resumo');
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
      const XLSX = await import('../xlsx.full.min.js?v=20261212a');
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
    const XLSX = await import('../xlsx.full.min.js?v=20261212a');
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

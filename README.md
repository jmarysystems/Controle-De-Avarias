# Controle de Avarias

Sistema JMarySystems para registrar e acompanhar avarias de produtos por loja.

- **Dashboard** (`#/dashboard`, tela inicial): cards de resumo (avarias registradas,
  quantidade total, valor total, lojas com avaria) e resultado por estabelecimento,
  por fornecedor (top 15) e por categoria, com barras proporcionais ao valor.
- **Controle de Avarias** (`#/avarias`): pesquisa por Loja, SKU/EAN, descrição do
  produto, código do fornecedor (CNPJ/CPF ou código) e descrição do fornecedor;
  tabela com SKU, EAN, descrição, loja, valor unitário, quantidade, valor total,
  data e nº da avaria. Botões: Exportar Planilha, Importar Planilha Produtos e
  Adicionar Produto (com busca do produto no cadastro e do fornecedor).

## Banco de dados

Tabela `avarias` no Supabase (mesmo projeto dos outros sistemas):

`id, loja_id, produto_id, sku, ean, descricao, fornecedor_id, cod_fornecedor,
fornecedor, categoria, valor_unitario, quantidade, valor_total, numero_avaria,
data, criado_em, criado_por`

RLS por módulo `controle_avarias` (`pode_no_modulo`). Login com CPF/CNPJ
(domínio `cotacao.app`), como nos demais sistemas.

## Importação de planilha

Colunas reconhecidas (sem diferenciar maiúsculas/acentos): Loja (nome ou número
01–04), SKU, EAN, Descrição, Valor Unitário, Quantidade, Nº Avaria, Data,
Fornecedor e Cód. Fornecedor (opcionais). Produto não localizado no cadastro é
gravado com os dados da planilha (`produto_id` nulo).

Versão v20261212a.

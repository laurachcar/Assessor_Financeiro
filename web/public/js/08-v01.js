/* Assessor Financeiro, versão 01 (gerado de assessor/fonte-v01: v01.js v01b.js v01c.js v02.js v03.js v04.js v04b.js v04c.js vweb.js). Não edite aqui: edite as fontes e gere de novo. */
/* ===== Versão 01 (dez/2026): fixos automáticos, Cadastro, Painel interativo, parcelas por cartão,
   menu de perfil, central de avisos e botão Assessor ===== */

// ------------------------------------------------------------ campos novos
FORMULARIOS.lancamento.campos.push({ nome: 'Juros', tipo: 'moeda', rotulo: 'Juros embutidos no preço (R$)' });
ABAS.Lancamentos.cabecalho = ABAS.Lancamentos.cabecalho.concat(['Juros', 'Fixo ref']);
FORMULARIOS.limites = {
  titulo: 'Limites de gasto', aba: 'Limites', modo: 'upsert', chave: 'Limite',
  ajuda: 'Um teto por mês para um tipo de gasto (ex.: Uber, delivery, compras). Escolha a categoria, a subcategoria e/ou palavras da descrição separadas por vírgula (ex.: ifood, rappi). Ao chegar em 80% e 100%, aparece um aviso.',
  campos: [
    { nome: 'Limite', tipo: 'texto', obrigatorio: true, rotulo: 'Nome do limite' },
    { nome: 'Categoria', tipo: 'lista', fonte: 'categorias' },
    { nome: 'Subcategoria', tipo: 'lista', fonte: 'subcategorias', dependeDe: 'Categoria' },
    { nome: 'Palavras', tipo: 'texto', rotulo: 'Palavras na descrição' },
    { nome: 'Valor mensal', tipo: 'moeda', obrigatorio: true, positivo: true },
    { nome: 'Ativo', tipo: 'simnao', padrao: 'Sim' }
  ]
};
ABAS.Limites = { tipo: 'dados', cabecalho: ['Limite', 'Categoria', 'Subcategoria', 'Palavras', 'Valor mensal', 'Ativo'] };
PLANILHAS.splice(PLANILHAS.length - 1, 0, { aba: 'Limites', titulo: 'Limites de gasto', form: 'limites' });
SUBABAS_CAD.splice(SUBABAS_CAD.length - 1, 0, ['Limites', 'Limites de gasto']);

// ------------------------------------------------------------ utilidades
function somaV(lista) { return arred2(lista.reduce((s, l) => s + (Number(l['Valor']) || 0), 0)); }
function lancMes(mes, tipo) { return db.Lancamentos.filter(l => l['Tipo'] === tipo && mesDe(l['Data']) === mes); }
function saldoContas() { return arred2(db.Contas.filter(c => ehSim(c['Ativa']) && c['Tipo'] !== 'Investimento').reduce((s, c) => s + (Number(c['Saldo atual']) || 0), 0)); }
function variacao(atual, ant) { return ant ? (atual - ant) / ant : null; }
function htmlVar(v, inverso) {
  if (v === null || !isFinite(v)) return '<span class="nota">sem mês anterior</span>';
  const ruim = inverso ? v < 0 : v > 0;
  return `<span class="${Math.abs(v) < 0.005 ? '' : ruim ? 'neg' : 'pos'}">${v > 0 ? '▲ +' : v < 0 ? '▼ ' : ''}${Math.round(v * 100)}%</span> <span class="nota">vs mês anterior</span>`;
}
function nomeMesCurto(m) { return NOMES_MESES[Number(m.slice(5)) - 1]; }
function diaDoFixo(f, mes) { const p = mes.split('-').map(Number); return Math.min(Number(f['Dia']) || 1, diasNoMes(p[0], p[1])); }
function ehCartao(nome) { return db.Cartoes.some(c => c['Cartão'] === nome); }

// ------------------------------------------------------------ 2.2 fixos automáticos
/** Chave de um fixo em um mês: impede lançar duas vezes, mesmo se você apagar o lançamento. */
function chaveFixo(f, mes) { return 'FX|' + normalizarTexto(f['Descrição']) + '|' + mes; }

/** Situação de cada fixo ativo no mês: já lançado ou a vencer. */
function fixosDoMes(mes, tipo) {
  const feitos = new Set(db.FixosLancados || []);
  const hojeDia = HOJE.getDate();
  return db.Fixos.filter(f => (!tipo || f['Tipo'] === tipo) && fixoAtivoNoMes(f, mes)).map(f => {
    const k = chaveFixo(f, mes);
    const lancado = feitos.has(k) || db.Lancamentos.some(l => l['Fixo ref'] === k);
    const dia = diaDoFixo(f, mes);
    return { f, k, lancado, dia, valor: Number(f['Valor']) || 0, vencido: mes < MES || (mes === MES && dia <= hojeDia) };
  });
}

/**
 * Lança sozinho cada fixo quando chega o dia dele (a partir do mês em que a versão 01 foi aberta).
 * Se já existe no mês um lançamento com a mesma descrição, ou mesma categoria e valor, ele é reaproveitado.
 */
function lancarFixos() {
  const desde = db.cfg.fixos_auto_desde || MES;
  const feitos = new Set(db.FixosLancados);
  let novos = 0;
  db.Fixos.forEach(f => {
    if (!ehSim(f['Ativo'])) return;
    if (f['Tipo'] === 'Entrada' && ehCartao(f['Conta/Cartão'])) return;
    let mes = mesDe(f['Início']) > desde ? mesDe(f['Início']) : desde;
    for (let guarda = 0; mes <= MES && guarda < 36; mes = somarMeses(mes, 1), guarda++) {
      if (!fixoAtivoNoMes(f, mes)) continue;
      const k = chaveFixo(f, mes);
      if (feitos.has(k)) continue;
      const dia = diaDoFixo(f, mes);
      if (mes === MES && dia > HOJE.getDate()) continue;
      const valor = Number(f['Valor']) || 0;
      const existente = db.Lancamentos.find(l => mesDe(l['Data']) === mes && l['Tipo'] === f['Tipo'] && !l['Fixo ref'] &&
        (normalizarTexto(l['Descrição']) === normalizarTexto(f['Descrição']) || (l['Categoria'] === f['Categoria'] && Math.abs(Number(l['Valor']) - valor) <= Math.max(1, valor * 0.01) && l['Origem'] === 'Fixo')));
      if (existente) existente['Fixo ref'] = k;
      else {
        const p = mes.split('-').map(Number);
        const antes = db.Lancamentos.length;
        lancar(db, { 'Data': new Date(p[0], p[1] - 1, dia), 'Descrição': f['Descrição'], 'Valor': valor, 'Tipo': f['Tipo'], 'Categoria': f['Categoria'], 'Subcategoria': f['Subcategoria'] || '',
          'Centro de custo': f['Centro de custo'] || '', 'Conta/Cartão': f['Conta/Cartão'] || '', 'Parcelas': 1 }, 'FX' + Date.now().toString(36) + (novos + 1), 'Fixo');
        db.Lancamentos.slice(antes).forEach(l => { l['Fixo ref'] = k; });
        novos++;
      }
      feitos.add(k); db.FixosLancados.push(k);
    }
  });
  if (novos) { verificarAlertas(); guardar(); }
  return novos;
}

// ------------------------------------------------------------ migração
const migrarV4 = migrar;
migrar = function () {
  migrarV4();
  if (!Array.isArray(db.Limites)) db.Limites = [];
  if (!Array.isArray(db.FixosLancados)) db.FixosLancados = [];
  if (!Array.isArray(db.AvisosLidos)) db.AvisosLidos = [];
  if (!db.cfg.fixos_auto_desde) db.cfg.fixos_auto_desde = MES;
  if (!db.Limites.length && !db.cfg.limites_semeados) {
    db.cfg.limites_semeados = true;
    const temCat = n => db.Categorias.some(c => c['Categoria'] === n);
    if (temCat('Transporte')) db.Limites.push({ 'Limite': 'Uber e 99', 'Categoria': 'Transporte', 'Subcategoria': '', 'Palavras': 'uber, 99', 'Valor mensal': 400, 'Ativo': 'Sim' });
    if (temCat('Lazer')) db.Limites.push({ 'Limite': 'Delivery', 'Categoria': '', 'Subcategoria': '', 'Palavras': 'ifood, rappi, delivery, ze delivery', 'Valor mensal': 500, 'Ativo': 'Sim' });
    if (temCat('Compras')) db.Limites.push({ 'Limite': 'Compras', 'Categoria': 'Compras', 'Subcategoria': '', 'Palavras': '', 'Valor mensal': Number((db.Categorias.find(c => c['Categoria'] === 'Compras') || {})['Meta mensal']) || 1200, 'Ativo': 'Sim' });
  }
  lancarFixos();
};

// ------------------------------------------------------------ 2.4 juros no lançamento
const salvarLancamentoV0 = salvarLancamento;
salvarLancamento = function (v) {
  const antes = db.Lancamentos.length;
  const r = salvarLancamentoV0(v);
  const juros = Number(v['Juros']) || 0;
  if (r.ok && juros > 0) {
    const novas = db.Lancamentos.slice(antes);
    const parte = Math.floor(juros / novas.length * 100) / 100;
    novas.forEach((l, i) => { l['Juros'] = i === 0 ? arred2(juros - parte * (novas.length - 1)) : parte; });
    r.mensagem += ' Juros de ' + brl(juros) + ' registrados.';
  }
  return r;
};
const formRapidoV4 = formRapido;
formRapido = function () {
  const r = rapido;
  if (r.tipo !== 'Saída') return formRapidoV4();
  return formRapidoV4().replace(/(<div><label>Parcelas<\/label>.*?<\/div>)/, `$1<div><label title="Quanto do preço é juros (parcelado com juros, financiamento)">Juros no preço (R$)</label><input id="rap-juros" value="${esc(r.juros || '')}" inputmode="decimal" placeholder="0,00 se sem juros"></div>`);
};
const lerRapidoV4 = lerRapido;
lerRapido = function () { lerRapidoV4(); const j = document.getElementById('rap-juros'); if (j) rapido.juros = j.value; };
const salvarRapidoV4 = salvarRapido;
salvarRapido = function () {
  const antes = db.Lancamentos.length;
  const juros = rapido.tipo === 'Saída' ? parseValorBR(rapido.juros || '0') : 0;
  if (rapido.juros && (isNaN(juros) || juros < 0)) { rapidoMsg = { ok: false, texto: ['Juros: valor inválido.'] }; return false; }
  const ok = salvarRapidoV4();
  if (ok && juros > 0) {
    const novas = db.Lancamentos.slice(antes).filter(l => l['Origem'] !== 'Fixo');
    const parte = Math.floor(juros / novas.length * 100) / 100;
    novas.forEach((l, i) => { l['Juros'] = i === 0 ? arred2(juros - parte * (novas.length - 1)) : parte; });
    if (rapidoMsg && rapidoMsg.ok) rapidoMsg.texto.push('Juros de ' + brl(juros) + ' registrados.');
    guardar();
  }
  if (ok) rapido.juros = '';
  return ok;
};
function jurosMes(mes) { return arred2(db.Lancamentos.filter(l => mesDe(l['Data']) === mes).reduce((s, l) => s + (Number(l['Juros']) || 0), 0)); }

// ------------------------------------------------------------ 2.1 e 2.3 Cadastro: entradas, saídas, saldo, fixos, parcelas
telaCadastro = function (c) {
  if (!SUBABAS_CAD.some(s => s[0] === planAtual)) planAtual = 'Lancamentos';
  const mes = /^\d{4}-\d{2}$/.test(filtroCad.periodo) ? filtroCad.periodo : MES;
  const ent = somaV(lancMes(mes, 'Entrada')), sai = somaV(lancMes(mes, 'Saída'));
  const fx = fixosDoMes(mes, 'Saída');
  const fxTot = arred2(fx.reduce((s, x) => s + x.valor, 0)), fxLanc = arred2(fx.filter(x => x.lancado).reduce((s, x) => s + x.valor, 0));
  const fxEnt = fixosDoMes(mes, 'Entrada'), fxEntTot = arred2(fxEnt.reduce((s, x) => s + x.valor, 0));
  const parcAberto = arred2(c.resumoParc.compras.reduce((s, x) => s + (x.restantes > 0 ? x.valorRestante : 0), 0));
  const parcMes = arred2(c.parcelas[mes] || 0);
  const juros = jurosMes(mes);
  const saldo = arred2(ent - sai);
  let corpo;
  if (planAtual === 'Lancamentos') corpo = telaLancCadastro();
  else if (planAtual === 'Parcelas') corpo = telaParcelas(c);
  else corpo = telaPlanilha();
  const acoes = `<div class="linha" style="margin-top:12px">
      <button class="btn sec peq" id="exp-json">Baixar backup</button>
      <label class="btn sec peq" style="margin:0;font-weight:600">Restaurar backup<input type="file" id="imp-json" accept=".json,application/json" hidden></label>
      ${planAtual === 'Parcelas' ? '' : '<button class="btn sec peq" id="exp-csv">Baixar CSV desta aba</button>'}
      <button class="btn sec peq" id="meus-dados">Começar com os meus dados</button>
    </div>`;
  return `<div class="titulo-pag"><h2>Cadastro</h2><p>A base do sistema: tudo que entra e sai, parcelas, fixos, cartões e contas.</p></div>
  ${formRapido()}
  <div class="kpis secao">
    <div class="kpi"><div class="rot">Entradas em ${rotuloMes(mes)}</div><div class="val pos">${brl(ent)}</div><div class="det">${fxEntTot ? brl(fxEntTot) + ' em entradas fixas' : 'sem entradas fixas'}</div></div>
    <div class="kpi"><div class="rot">Saídas em ${rotuloMes(mes)}</div><div class="val neg">${brl(sai)}</div><div class="det">${juros ? 'inclui ' + brl(juros) + ' de juros' : 'sem juros registrados'}</div></div>
    <div class="kpi"><div class="rot">Saldo do mês</div><div class="val ${saldo < 0 ? 'neg' : 'pos'}">${brl(saldo)}</div><div class="det">nas contas: ${brl(saldoContas())}</div></div>
    <div class="kpi"><div class="rot">Fixos do mês</div><div class="val">${brl(fxTot)}</div><div class="det">${fx.length} fixo(s) e dívida(s) de saída · ${brl(fxLanc)} lançados · ${brl(arred2(fxTot - fxLanc))} a vencer</div></div>
    <div class="kpi"><div class="rot">Parcelas em aberto</div><div class="val">${brl(parcAberto)}</div><div class="det">${brl(parcMes)} nas faturas de ${rotuloMes(mes)}</div></div>
  </div>
  <p class="nota" style="margin:6px 0 0">Os números acima seguem o mês escolhido no filtro Período. Os fixos agora são lançados sozinhos no dia de cada um (origem "Fixo"); se você já tinha lançado à mão com o mesmo nome, ele não duplica.</p>
  <div class="card secao">${subabasCadastro()}${corpo}${acoes}</div>`;
};

// ------------------------------------------------------------ 5 Parcelas por cartão: total do mês e do seguinte
function faturaCartao(nome, mes) {
  const ls = db.Lancamentos.filter(l => l['Conta/Cartão'] === nome && l['Tipo'] === 'Saída' && mesDe(l['Mês fatura']) === mes);
  const parc = somaV(ls.filter(l => l['Parcela']));
  return { total: somaV(ls), parcelas: parc, avista: arred2(somaV(ls) - parc), n: ls.length };
}
const telaParcelasV0 = telaParcelas;
// telaParcelas: ver v02.js

/** Próximo vencimento de fatura de um cartão a partir de hoje, com o valor da fatura. */
function vencimentoProximo(k) {
  const dv = Number(k['Dia vencimento']);
  if (!dv) return null;
  const hj = hoje0();
  for (let i = 0; i < 2; i++) {
    const mes = somarMeses(MES, i), p = mes.split('-').map(Number);
    const d = new Date(p[0], p[1] - 1, Math.min(dv, diasNoMes(p[0], p[1])));
    if (d >= hj) return { data: d, dias: difDias(hj, d), mes, valor: faturaCartao(k['Cartão'], mes).total };
  }
  return null;
}

// ------------------------------------------------------------ 1 PAINEL interativo
let pf = { mes: MES, centro: '', conta: '', cat: '' };

function passaFiltro(r) {
  if (pf.centro && (r['Centro de custo'] || '') !== pf.centro) return false;
  if (pf.conta && (r['Conta/Cartão'] || '') !== pf.conta) return false;
  return true;
}
function saidasFiltradas(mes) { return lancMes(mes, 'Saída').filter(passaFiltro).filter(l => !pf.cat || l['Categoria'] === pf.cat); }
function entradasFiltradas(mes) { return lancMes(mes, 'Entrada').filter(passaFiltro); }
function agrupar(lista, campo) {
  const r = {};
  lista.forEach(l => { const k = l[campo] || (campo === 'Subcategoria' ? '(sem subcategoria)' : '(sem categoria)'); r[k] = arred2((r[k] || 0) + (Number(l['Valor']) || 0)); });
  return r;
}

/** Média dos gastos variáveis (sem fixos e sem parcelas) dos 3 meses fechados antes do mês dado. */
function mediaVariaveis(mesRef) {
  let s = 0, n = 0;
  for (let i = 1; i <= 3; i++) {
    const m = somarMeses(mesRef, -i);
    const ls = saidasFiltradas(m);
    if (!db.Lancamentos.some(l => mesDe(l['Data']) === m)) continue;
    s += somaV(ls.filter(l => l['Origem'] !== 'Fixo' && !l['Parcela'])); n++;
  }
  return n ? arred2(s / n) : 0;
}

// comprasPrevistasPorMes e previsaoMes: ver v02.js (prevMes)

// (previsaoMes removida)

function graficoEvolucao(meses, compras) {
  const w = 760, h = 230, mg = { e: 58, d: 8, t: 14, b: 34 };
  const dados = meses.map(m => {
    if (m <= MES) return { m, ent: somaV(entradasFiltradas(m)), sai: somaV(saidasFiltradas(m)), prev: false };
    const p = previsaoMes(m, compras);
    return { m, ent: p.entFix, sai: p.totalCom, prev: true };
  });
  const max = Math.max(100, ...dados.map(d => Math.max(d.ent, d.sai)));
  const y = v => mg.t + (1 - v / max) * (h - mg.t - mg.b);
  const bw = (w - mg.e - mg.d) / dados.length, b = Math.min(22, bw / 3);
  const ticks = [0, max / 2, max];
  return `<svg class="grafico evol" viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="Entradas e saídas por mês">
    <defs><pattern id="hach" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="var(--erro)" opacity=".35"/><line x1="0" y1="0" x2="0" y2="6" stroke="var(--erro)" stroke-width="3"/></pattern></defs>
    ${ticks.map(t => `<line x1="${mg.e}" x2="${w - mg.d}" y1="${y(t)}" y2="${y(t)}" stroke="var(--borda)"/><text x="${mg.e - 6}" y="${y(t) + 4}" text-anchor="end">${t >= 1000 ? (t / 1000).toFixed(t >= 10000 ? 0 : 1) + ' mil' : Math.round(t)}</text>`).join('')}
    ${dados.map((d, i) => {
      const x0 = mg.e + i * bw + bw / 2;
      const sel = d.m === pf.mes;
      return `<g class="evol-mes ${sel ? 'sel' : ''}" data-pmes="${d.m}" tabindex="0" role="button" aria-label="${rotuloMes(d.m)}">
        <rect x="${x0 - bw / 2 + 2}" y="${mg.t - 6}" width="${bw - 4}" height="${h - mg.t - mg.b + 8}" rx="6" class="fundo-mes"/>
        <rect x="${x0 - b - 1}" y="${y(d.ent)}" width="${b}" height="${Math.max(1, y(0) - y(d.ent))}" rx="3" fill="var(--ok)" opacity="${d.prev ? 0.45 : 1}"><title>${rotuloMes(d.m)}: entradas ${d.prev ? 'fixas previstas ' : ''}${brl(d.ent)}</title></rect>
        <rect x="${x0 + 1}" y="${y(d.sai)}" width="${b}" height="${Math.max(1, y(0) - y(d.sai))}" rx="3" fill="${d.prev ? 'url(#hach)' : 'var(--erro)'}"><title>${rotuloMes(d.m)}: saídas ${d.prev ? 'previstas ' : ''}${brl(d.sai)}</title></rect>
        <text x="${x0}" y="${h - 18}" text-anchor="middle" class="${sel ? 'forte' : ''}">${nomeMesCurto(d.m)}</text>
        ${d.prev ? `<text x="${x0}" y="${h - 5}" text-anchor="middle">previsto</text>` : ''}
      </g>`;
    }).join('')}
  </svg>
  <div class="legenda"><span><i style="background:var(--ok)"></i>Entradas</span><span><i style="background:var(--erro)"></i>Saídas</span><span><i class="hach"></i>Previsão (fixos + parcelas + média de variáveis + compras do Buyer)</span><span class="nota">Clique em um mês para ver o detalhe.</span></div>`;
}

function barrasCategorias(mes) {
  const ant = somarMeses(mes, -1);
  const campo = pf.cat ? 'Subcategoria' : 'Categoria';
  const atual = agrupar(saidasFiltradas(mes), campo), anterior = agrupar(saidasFiltradas(ant), campo);
  const metas = {};
  if (!pf.cat) db.Categorias.forEach(c => { if (Number(c['Meta mensal']) > 0) metas[c['Categoria']] = Number(c['Meta mensal']); });
  const nomes = [...new Set(Object.keys(atual).concat(Object.keys(anterior)))].sort((a, b) => (atual[b] || 0) - (atual[a] || 0) || (anterior[b] || 0) - (anterior[a] || 0));
  const max = Math.max(1, ...nomes.map(n => Math.max(atual[n] || 0, anterior[n] || 0, metas[n] || 0)));
  const tot = arred2(Object.values(atual).reduce((s, v) => s + v, 0));
  if (!nomes.length) return '<p class="nota">Nenhuma saída neste filtro.</p>';
  return `<div class="cat-lista">${nomes.map(n => {
    const v = atual[n] || 0, a = anterior[n] || 0, meta = metas[n] || 0;
    const p = meta ? v / meta : 0;
    const vr = variacao(v, a);
    return `<button class="cat-row" ${pf.cat ? '' : `data-pcat="${esc(n)}"`} title="${pf.cat ? '' : 'Ver subcategorias de ' + esc(n)}">
      <span class="cat-nome">${esc(n)}</span>
      <span class="cat-barras">
        <span class="b-atual ${meta && p >= 1 ? 'erro' : meta && p >= 0.8 ? 'aviso' : ''}" style="width:${v / max * 100}%"></span>
        <span class="b-ant" style="width:${a / max * 100}%" title="${rotuloMes(ant)}: ${brl(a)}"></span>
        ${meta ? `<span class="b-meta" style="left:${meta / max * 100}%" title="Meta ${brl(meta)}"></span>` : ''}
      </span>
      <span class="cat-val"><b>${brl(v)}</b><span class="nota">${tot ? Math.round(v / tot * 100) + '% do total' : ''}${meta ? ' · ' + Math.round(p * 100) + '% da meta' : ''} · <span class="cat-var ${vr === null ? 'nota' : vr > 0.005 ? 'neg' : vr < -0.005 ? 'pos' : 'nota'}">${vr === null ? 'novo' : (vr > 0 ? '+' : '') + Math.round(vr * 100) + '%'}</span></span></span>
    </button>`;
  }).join('')}</div>
  <div class="legenda"><span><i style="background:var(--primaria)"></i>${rotuloMes(mes)}</span><span><i style="background:var(--barra2)"></i>${rotuloMes(ant)}</span>${pf.cat ? '' : '<span><i class="tr-meta"></i>Meta</span>'}<span class="nota">% à direita: variação contra o mês anterior.</span></div>`;
}

function oQueMudou(mes) {
  const ant = somarMeses(mes, -1);
  const a = agrupar(saidasFiltradas(mes), pf.cat ? 'Subcategoria' : 'Categoria'), b = agrupar(saidasFiltradas(ant), pf.cat ? 'Subcategoria' : 'Categoria');
  const difs = [...new Set(Object.keys(a).concat(Object.keys(b)))].map(k => ({ k, d: arred2((a[k] || 0) - (b[k] || 0)), v: a[k] || 0, ant: b[k] || 0 })).filter(x => Math.abs(x.d) >= 1);
  const sub = difs.filter(x => x.d > 0).sort((x, y) => y.d - x.d).slice(0, 3), desc = difs.filter(x => x.d < 0).sort((x, y) => x.d - y.d).slice(0, 3);
  const li = x => `<li><b>${esc(x.k)}</b>: ${brl(x.ant)} → ${brl(x.v)} <span class="${x.d > 0 ? 'neg' : 'pos'}">(${x.d > 0 ? '+' : ''}${brl(x.d)})</span></li>`;
  return `<div class="baloes"><div class="balao"><h4>▲ Subiu</h4><ul>${sub.map(li).join('') || '<li class="nota">nada subiu</li>'}</ul></div><div class="balao"><h4>▼ Caiu</h4><ul>${desc.map(li).join('') || '<li class="nota">nada caiu</li>'}</ul></div></div>
  ${mes === MES ? `<p class="nota">O mês atual ainda está em andamento (dia ${HOJE.getDate()} de ${diasNoMes(HOJE.getFullYear(), HOJE.getMonth() + 1)}), então a comparação é parcial.</p>` : ''}`;
}

telaPainel = function (c) {
  const op = opcoes();
  const mes = pf.mes, ant = somarMeses(mes, -1);
  const ent = somaV(entradasFiltradas(mes)), sai = somaV(saidasFiltradas(mes));
  const entA = somaV(entradasFiltradas(ant)), saiA = somaV(saidasFiltradas(ant));
  const compras = comprasPrevistasPorMes();
  const prox = previsaoMes(somarMeses(MES, 1), compras);
  const meses = [];
  for (let i = -5; i <= 3; i++) meses.push(somarMeses(mes > MES ? MES : mes, i));
  const futuros = proximosMeses(MES, 7);
  const prev = futuros.map(m => previsaoMes(m, compras));
  // mês atual: realizado + fixos que ainda vão vencer + o que falta de variáveis pela média
  const atual = prev[0];
  const fxFalta = arred2(fixosDoMes(MES, 'Saída').filter(x => !x.lancado && passaFiltro(x.f) && (!pf.cat || x.f['Categoria'] === pf.cat)).reduce((s, x) => s + x.valor, 0));
  const varReal = somaV(saidasFiltradas(MES).filter(l => l['Origem'] !== 'Fixo' && !l['Parcela']));
  const previstoAtual = arred2(somaV(saidasFiltradas(MES)) + fxFalta + Math.max(0, atual.variaveis - varReal));
  const reserva = db.Aporte_Reserva.length ? Number(db.Aporte_Reserva[db.Aporte_Reserva.length - 1]['Reserva depois']) : 0;
  const metaRes = Number(db.cfg.meta_reserva) || 0;
  const orc = resumoMes(mes).filter(o => !pf.cat || o.categoria === pf.cat).sort((a, b) => b.pct - a.pct);
  const lims = (db.Limites || []).filter(l => ehSim(l['Ativo'])).map(l => ({ l, gasto: gastoLimite(l, mes), teto: Number(l['Valor mensal']) || 0 }));
  const sel = (id, lista, v, todos) => `<select id="${id}"><option value="">${todos}</option>${lista.map(o => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
  const filtrosAtivos = pf.centro || pf.conta || pf.cat;
  return `<div class="titulo-pag"><h2>Painel</h2>
    <div class="mes-nav"><button class="btn sec peq" data-pnav="-1" aria-label="Mês anterior">‹</button><b>${rotuloMes(mes)}</b><button class="btn sec peq" data-pnav="1" aria-label="Próximo mês">›</button>${mes !== MES ? '<button class="btn fantasma peq" data-pnav="0">Mês atual</button>' : ''}</div></div>
  <div class="card filtros-painel"><div class="filtros" style="margin:0">
    <div><label>Centro de custo</label>${sel('pf-centro', op.centros, pf.centro, 'Todos')}</div>
    <div><label>Conta ou cartão</label>${sel('pf-conta', op.contasECartoes, pf.conta, 'Todos')}</div>
    <div><label>Categoria</label>${sel('pf-cat', op.categorias.filter(x => categoriasDoTipo('Saída').indexOf(x) >= 0), pf.cat, 'Todas')}</div>
    ${filtrosAtivos ? '<div style="flex:0 0 auto"><button class="btn sec peq" data-plimpar="1">Limpar filtros</button></div>' : ''}
  </div></div>
  <div class="kpis secao">
    <div class="kpi"><div class="rot">Entradas</div><div class="val pos">${brl(ent)}</div><div class="det">${htmlVar(variacao(ent, entA), true)}</div></div>
    <div class="kpi"><div class="rot">Saídas${pf.cat ? ' em ' + esc(pf.cat) : ''}</div><div class="val neg">${brl(sai)}</div><div class="det">${htmlVar(variacao(sai, saiA))}</div></div>
    <div class="kpi"><div class="rot">Saldo do mês</div><div class="val ${ent - sai < 0 ? 'neg' : 'pos'}">${brl(ent - sai)}</div><div class="det">mês anterior: ${brl(entA - saiA)}</div></div>
    ${mes === MES ? `<div class="kpi"><div class="rot">Previsto até o fim do mês</div><div class="val">${brl(previstoAtual)}</div><div class="det">${brl(fxFalta)} de fixos a vencer + variáveis pela média</div></div>` : ''}
    <div class="kpi destaque"><div class="rot">Previsão de ${rotuloMes(prox.mes)}</div><div class="val">${brl(prox.totalCom)}</div><div class="det">${brl(prox.parcelas)} em parcelas · ${brl(prox.saiFix)} de fixos${prox.compras ? ' · ' + brl(prox.compras) + ' em compras' : ''}</div></div>
  </div>
  <div class="dupla2 secao">
    <div class="card"><div class="linha" style="justify-content:space-between;margin-bottom:8px"><h2 style="margin:0">${pf.cat ? 'Subcategorias de ' + esc(pf.cat) : 'Gastos por categoria'}</h2>${pf.cat ? '<button class="btn sec peq" data-pcat="">‹ Todas as categorias</button>' : '<span class="nota">clique para abrir as subcategorias</span>'}</div>
      ${barrasCategorias(mes)}</div>
    <div class="card"><h2>Comparativo com ${rotuloMes(ant)}</h2>${oQueMudou(mes)}
      <div class="tabela"><table class="mini-tab"><tr><th></th><th class="r">${nomeMesCurto(ant)}</th><th class="r">${nomeMesCurto(mes)}</th><th class="r">Diferença</th></tr>
        <tr><td>Entradas</td><td class="r">${brl(entA)}</td><td class="r">${brl(ent)}</td><td class="r ${ent - entA < 0 ? 'neg' : 'pos'}">${brl(ent - entA)}</td></tr>
        <tr><td>Saídas</td><td class="r">${brl(saiA)}</td><td class="r">${brl(sai)}</td><td class="r ${sai - saiA > 0 ? 'neg' : 'pos'}">${brl(sai - saiA)}</td></tr>
        <tr><td>Juros pagos</td><td class="r">${brl(jurosMes(ant))}</td><td class="r">${brl(jurosMes(mes))}</td><td class="r">${brl(jurosMes(mes) - jurosMes(ant))}</td></tr>
      </table></div></div>
  </div>
  <div class="card secao"><h2>Entradas e saídas mês a mês</h2>${graficoEvolucao(meses, compras)}</div>
  <div class="card secao"><div class="linha" style="justify-content:space-between"><h2 style="margin:0">Previsão de custos e parcelas</h2><span class="nota">variáveis = média dos 3 últimos meses (${brl(atual.variaveis)})</span></div>
    <div class="tabela"><table>
      <tr><th>Mês</th><th class="r">Entradas fixas</th><th class="r">Fixos e dívidas</th><th class="r">Parcelas</th><th class="r">Variáveis</th><th class="r">Total previsto</th><th class="r">Compras do Buyer</th><th class="r">Total com compras</th><th class="r">Sobra</th></tr>
      ${prev.map((p, i) => `<tr class="${p.mes === pf.mes ? 'sel-linha' : ''}"><td><b>${rotuloMes(p.mes)}</b>${i === 0 ? ' <span class="nota">(em andamento)</span>' : ''}</td><td class="r pos">${brl(p.entFix)}</td><td class="r">${brl(p.saiFix)}</td><td class="r">${brl(p.parcelas)}</td><td class="r">${brl(p.variaveis)}</td><td class="r"><b>${brl(p.total)}</b></td><td class="r" title="${esc(p.itensCompra.join(', '))}">${p.compras ? brl(p.compras) : '—'}</td><td class="r"><b>${brl(p.totalCom)}</b></td><td class="r"><b class="${p.sobra < 0 ? 'neg' : 'pos'}">${brl(p.sobra)}</b></td></tr>`).join('')}
    </table></div>
    <p class="nota">"Total previsto" é o custo real esperado; "Total com compras" soma o que está planejado no Buyer, pela data prevista que você informar (ou pela data que o Buyer recomenda) e já dividido nas parcelas. Passe o mouse em Compras para ver os itens.</p></div>
  <div class="grade secao">
    <div class="card"><h2>Orçamento de ${rotuloMes(mes)}</h2>
      ${orc.map(o => `<div style="margin:8px 0"><div class="linha" style="justify-content:space-between"><span>${esc(o.categoria)}</span><span class="nota">${brl(o.realizado)} de ${brl(o.meta)} · ${pct(o.pct)}</span></div>${barraPct(o.pct)}</div>`).join('') || '<p class="nota">Cadastre metas em Cadastro › Categorias.</p>'}
    </div>
    <div class="card"><h2>Limites de gasto</h2>
      ${lims.map(x => `<div style="margin:8px 0"><div class="linha" style="justify-content:space-between"><span>${esc(x.l['Limite'])}</span><span class="nota">${brl(x.gasto)} de ${brl(x.teto)}</span></div>${barraPct(x.teto ? x.gasto / x.teto : 0)}</div>`).join('') || '<p class="nota">Nenhum limite. Crie em Cadastro › Limites de gasto.</p>'}
      <h2 class="secao">Reserva de emergência</h2>
      <div class="num">${brl(reserva)}</div><div class="nota">Meta ${brl(metaRes)}</div>
      <div style="margin:8px 0"><div class="barra"><div style="width:${metaRes ? Math.min(100, Math.round(reserva / metaRes * 100)) : 0}%"></div></div></div>
    </div>
  </div>`;
};

/** Quanto já foi gasto em um limite no mês (categoria, subcategoria e/ou palavras da descrição). */
function gastoLimite(lim, mes) {
  const pal = String(lim['Palavras'] || '').split(',').map(s => normalizarTexto(s).trim()).filter(Boolean);
  if (!lim['Categoria'] && !lim['Subcategoria'] && !pal.length) return 0;
  return somaV(lancMes(mes, 'Saída').filter(l => {
    if (lim['Categoria'] && l['Categoria'] !== lim['Categoria']) return false;
    if (lim['Subcategoria'] && l['Subcategoria'] !== lim['Subcategoria']) return false;
    if (pal.length) { const d = ' ' + normalizarTexto(l['Descrição']) + ' '; return pal.some(p => d.indexOf(p) >= 0); }
    return true;
  }));
}

document.addEventListener('click', e => {
  if (abaAtual !== 'painel') return;
  const g = e.target.closest('[data-pmes],[data-pcat],[data-pnav],[data-plimpar]');
  if (!g) return;
  if (g.dataset.pmes) pf.mes = g.dataset.pmes;
  else if (g.dataset.pcat !== undefined) pf.cat = g.dataset.pcat;
  else if (g.dataset.pnav !== undefined) { const n = Number(g.dataset.pnav); pf.mes = n === 0 ? MES : somarMeses(pf.mes, n); }
  else if (g.dataset.plimpar) Object.assign(pf, { centro: '', conta: '', cat: '' });
  render();
});
document.addEventListener('keydown', e => {
  if (abaAtual !== 'painel' || (e.key !== 'Enter' && e.key !== ' ')) return;
  const g = e.target.closest && e.target.closest('[data-pmes]');
  if (g) { e.preventDefault(); pf.mes = g.dataset.pmes; render(); }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (abaAtual === 'painel' && t.id && t.id.indexOf('pf-') === 0) { pf[t.id.slice(3)] = t.value; render(); }
});

// ------------------------------------------------------------ CENTRAL DE AVISOS
const ICONES_AVISO = { vencimento: '📅', limite: '🚦', orcamento: '📊', compra: '🛒', preco: '🏷️', meta: '🏆', saldo: '⚠️', importacao: '📥', aporte: '💰' };

function gerarAvisos() {
  const av = [];
  const hj = hoje0();
  const add = (id, tipo, titulo, texto, aba, nivel) => av.push({ id, tipo, titulo, texto, aba, nivel: nivel || 'info' });
  // vencimentos de fatura (até 5 dias) e de contas fixas (até 3 dias)
  cartoesAtivos().forEach(k => {
    const v = vencimentoProximo(k);
    if (v && v.dias <= 5 && v.valor > 0) add('venc|' + k['Cartão'] + '|' + v.mes, 'vencimento', 'Fatura do ' + k['Cartão'] + (v.dias === 0 ? ' vence hoje' : ' vence em ' + v.dias + ' dia(s)'), brl(v.valor) + ' com vencimento em ' + dataBR(diaChave(v.data)) + '.', 'parcelas', v.dias <= 1 ? 'erro' : 'aviso');
  });
  fixosDoMes(MES, 'Saída').forEach(x => {
    const d = new Date(HOJE.getFullYear(), HOJE.getMonth(), x.dia), dias = difDias(hj, d);
    if (dias >= 0 && dias <= 3 && !ehCartao(x.f['Conta/Cartão'])) add('fixo|' + x.k, 'vencimento', x.f['Descrição'] + (dias === 0 ? ' vence hoje' : ' vence em ' + dias + ' dia(s)'), brl(x.valor) + (x.f['Conta/Cartão'] ? ' pela conta ' + x.f['Conta/Cartão'] : '') + '. Lanço sozinho no dia.', 'cadastro', 'aviso');
  });
  // limites e orçamento
  const n1 = Number(db.cfg.alerta_pct1) || 80, n2 = Number(db.cfg.alerta_pct2) || 100;
  (db.Limites || []).filter(l => ehSim(l['Ativo'])).forEach(l => {
    const g = gastoLimite(l, MES), t = Number(l['Valor mensal']) || 0;
    if (!t) return;
    const p = g / t * 100;
    if (p >= n2) add('lim|' + l['Limite'] + '|' + MES + '|' + n2, 'limite', 'Você atingiu o limite de ' + l['Limite'], brl(g) + ' de ' + brl(t) + ' em ' + rotuloMes(MES) + '.', 'painel', 'erro');
    else if (p >= n1) add('lim|' + l['Limite'] + '|' + MES + '|' + n1, 'limite', l['Limite'] + ' chegou a ' + Math.round(p) + '% do limite', brl(g) + ' de ' + brl(t) + '. Faltam ' + brl(t - g) + ' até o fim do mês.', 'painel', 'aviso');
  });
  resumoMes(MES).forEach(o => {
    if (o.pct * 100 >= n2) add('orc|' + o.categoria + '|' + MES + '|' + n2, 'orcamento', o.categoria + ' passou da meta do mês', brl(o.realizado) + ' de ' + brl(o.meta) + ' (' + pct(o.pct) + ').', 'painel', 'erro');
    else if (o.pct * 100 >= n1) add('orc|' + o.categoria + '|' + MES + '|' + n1, 'orcamento', o.categoria + ' chegou a ' + pct(o.pct) + ' da meta', brl(o.realizado) + ' de ' + brl(o.meta) + '.', 'painel', 'aviso');
  });
  // compras e preços
  let recs = [];
  try { recs = planoBuyer(); } catch (e) { recs = []; }
  recs.filter(r => r.status === 'agora').forEach(r => add('comp|' + r.item['Item'] + '|' + diaChave(r.data || hj), 'compra', 'Hora de comprar: ' + r.item['Item'], r.quando + (r.pag ? ', no ' + r.pag.forma + (r.pag.n > 1 ? ' em ' + r.pag.n + 'x' : '') : '') + ' por ' + brl(r.precoEsperado) + '.', 'buyer', 'ok'));
  db.Compras_Futuras.filter(c => (c['Status'] || 'Planejada') === 'Planejada').forEach(c => {
    const ofs = (c['Ofertas'] || []).filter(o => Number(o.preco) > 0);
    if (!ofs.length) return;
    const ult = ofs[ofs.length - 1], antes = ofs.slice(0, -1).map(o => Number(o.preco));
    const alvo = Number(c['Preço alvo']) || 0, ref = Number(c['Valor estimado']) || 0;
    const menorAntes = antes.length ? Math.min(...antes) : ref;
    if (alvo && Number(ult.preco) <= alvo) add('alvo|' + c['Item'] + '|' + ult.preco, 'preco', c['Item'] + ' chegou ao seu preço alvo', brl(ult.preco) + ' em ' + (ult.loja || 'loja') + ' (alvo ' + brl(alvo) + '). Bom momento para comprar.', 'buyer', 'ok');
    else if (menorAntes && Number(ult.preco) < menorAntes) add('baixou|' + c['Item'] + '|' + ult.preco, 'preco', 'O preço de ' + c['Item'] + ' baixou', brl(menorAntes) + ' → ' + brl(ult.preco) + ' em ' + (ult.loja || 'loja') + '.', 'buyer', 'ok');
  });
  // metas, reserva e aporte
  try {
    analisarMetas().forEach(a => { if (a.status === 'atingida') add('meta|' + a.m['Meta'] + '|' + a.alvo, 'meta', 'Meta atingida: ' + a.m['Meta'], 'Você chegou a ' + brl(a.pv) + ' de ' + brl(a.alvo) + '. Parabéns!', 'investir', 'ok'); });
  } catch (e) { /* sem metas */ }
  const reserva = db.Aporte_Reserva.length ? Number(db.Aporte_Reserva[db.Aporte_Reserva.length - 1]['Reserva depois']) : 0;
  if (Number(db.cfg.meta_reserva) && reserva >= Number(db.cfg.meta_reserva)) add('reserva|' + db.cfg.meta_reserva, 'meta', 'Reserva de emergência completa', 'A reserva chegou a ' + brl(reserva) + '. Daqui em diante todo o aporte vai para as metas.', 'investir', 'ok');
  if (HOJE.getDate() >= 10 && Number(db.cfg.aporte_mensal) > 0 && !db.Aporte_Reserva.some(a => mesDe(a['Mês']) === MES)) add('aporte|' + MES, 'aporte', 'Aporte de ' + rotuloMes(MES) + ' ainda não registrado', 'Meta de aporte: ' + brl(db.cfg.aporte_mensal) + '.', 'investir', 'aviso');
  // saldo e importações
  try {
    const neg = calcular().projecao.filter(p => p.saldoFinal < 0)[0];
    if (neg) add('neg|' + neg.mes, 'saldo', 'Saldo negativo previsto em ' + rotuloMes(neg.mes), 'A projeção de caixa chega a ' + brl(neg.saldoFinal) + '. Veja a Projeção de caixa.', 'projecao', 'erro');
  } catch (e) { /* sem projeção */ }
  const pend = db.Import_Staging.filter(l => l['Status'] === 'Pendente').length;
  if (pend) add('imp|' + pend + '|' + MES, 'importacao', pend + ' importação(ões) aguardando aprovação', 'Aprove ou descarte em Importação.', 'importacao', 'aviso');
  return av;
}
function avisosNaoLidos(av) { const lidos = new Set(db.AvisosLidos); return av.filter(a => !lidos.has(a.id)); }
function marcarLidos(ids) { const s = new Set(db.AvisosLidos); ids.forEach(i => s.add(i)); db.AvisosLidos = [...s].slice(-600); guardar(); }

// ------------------------------------------------------------ BOTÃO ASSESSOR: dicas de custos e investimentos
function dicasAssessor() {
  const custos = [], invest = [];
  const ant = somarMeses(MES, -1), ant2 = somarMeses(MES, -2), ant3 = somarMeses(MES, -3);
  const diasMes = diasNoMes(HOJE.getFullYear(), HOJE.getMonth() + 1), fracao = HOJE.getDate() / diasMes;
  resumoMes(MES).filter(o => o.pct >= 0.9 || (HOJE.getDate() >= 7 && o.pct > fracao + 0.25 && o.realizado > 100)).sort((a, b) => b.pct - a.pct).slice(0, 2).forEach(o =>
    custos.push({ t: o.categoria + ' já está em ' + pct(o.pct) + ' da meta', d: o.pct >= 1 ? 'Passou ' + brl(o.realizado - o.meta) + ' do planejado. Segure os gastos dessa categoria até o fim do mês ou ajuste a meta se ela estiver irreal.' : (HOJE.getDate() >= 7 ? 'No ritmo atual, termina o mês em ~' + brl(o.realizado / fracao) + ' (meta ' + brl(o.meta) + ').' : 'Só sobram ' + brl(o.meta - o.realizado) + ' e o mês está só começando.') + ' Faltam ' + (diasMes - HOJE.getDate()) + ' dias.', aba: 'painel' }));
  const a3 = {};
  [ant, ant2, ant3].forEach(m => Object.entries(agruparSimples(lancMes(m, 'Saída'))).forEach(([k, v]) => { a3[k] = (a3[k] || 0) + v / 3; }));
  const subiu = Object.entries(agruparSimples(lancMes(ant, 'Saída'))).map(([k, v]) => ({ k, v, med: a3[k] || 0 })).filter(x => x.med > 50 && x.v > x.med * 1.25).sort((a, b) => (b.v - b.med) - (a.v - a.med))[0];
  if (subiu) custos.push({ t: subiu.k + ' subiu em ' + rotuloMes(ant), d: 'Foi ' + brl(subiu.v) + ', contra uma média de ' + brl(subiu.med) + ' nos 3 meses anteriores (+' + Math.round((subiu.v / subiu.med - 1) * 100) + '%). Vale olhar o que aconteceu.', aba: 'painel' });
  const assin = arred2(db.Fixos.filter(f => f['Tipo'] === 'Saída' && fixoAtivoNoMes(f, MES) && /assinatura|streaming/i.test(normalizarTexto(f['Categoria'] + ' ' + f['Descrição']))).reduce((s, f) => s + Number(f['Valor']), 0));
  if (assin > 0) custos.push({ t: 'Assinaturas custam ' + brl(assin) + ' por mês', d: 'São ' + brl(assin * 12) + ' por ano. Cancele o que não usou nos últimos 30 dias ou reveze os streamings mês a mês.', aba: 'cadastro' });
  const juros3 = arred2([MES, ant, ant2].reduce((s, m) => s + jurosMes(m), 0));
  if (juros3 > 0) custos.push({ t: 'Você pagou ' + brl(juros3) + ' de juros em 3 meses', d: 'Prefira parcelar só sem juros ou juntar na reserva de compras e pagar à vista com desconto no Pix.', aba: 'cadastro' });
  const deliv = somaV(lancMes(MES, 'Saída').filter(l => /ifood|rappi|delivery|uber|99/.test(normalizarTexto(l['Descrição']))));
  if (deliv > 200) custos.push({ t: brl(deliv) + ' em delivery e aplicativos de transporte este mês', d: 'Um limite mensal ajuda: crie em Cadastro › Limites de gasto e eu aviso em 80% e 100%.', aba: 'cadastro' });
  const ent3 = (somaV(lancMes(ant, 'Entrada')) + somaV(lancMes(ant2, 'Entrada')) + somaV(lancMes(ant3, 'Entrada'))) / 3;
  const fixSai = arred2(db.Fixos.filter(f => f['Tipo'] === 'Saída' && fixoAtivoNoMes(f, MES)).reduce((s, f) => s + Number(f['Valor']), 0));
  if (ent3 > 0 && fixSai / ent3 > 0.5) custos.push({ t: 'Os fixos comem ' + Math.round(fixSai / ent3 * 100) + '% da sua renda', d: 'O ideal é ficar abaixo de 50%. Os maiores fixos são: ' + db.Fixos.filter(f => f['Tipo'] === 'Saída' && fixoAtivoNoMes(f, MES)).sort((a, b) => b['Valor'] - a['Valor']).slice(0, 3).map(f => f['Descrição'] + ' (' + brl(f['Valor']) + ')').join(', ') + '.', aba: 'cadastro' });
  const cards = cartoesAtivos().filter(k => Number(k['% cashback']) >= 0);
  const melhor = cards.slice().sort((a, b) => (Number(b['% cashback']) || 0) - (Number(a['% cashback']) || 0))[0];
  if (melhor && Number(melhor['% cashback']) > 0) {
    const perdido = arred2(lancMes(ant, 'Saída').filter(l => ehCartao(l['Conta/Cartão']) && l['Conta/Cartão'] !== melhor['Cartão'] && !l['Parcela']).reduce((s, l) => {
      const k = db.Cartoes.find(c => c['Cartão'] === l['Conta/Cartão']); return s + Number(l['Valor']) * ((Number(melhor['% cashback']) - (Number(k && k['% cashback']) || 0)) / 100);
    }, 0));
    if (perdido >= 5) custos.push({ t: 'Use mais o ' + melhor['Cartão'] + ' (' + melhor['% cashback'] + '% de cashback)', d: 'Em ' + rotuloMes(ant) + ', as compras à vista em outros cartões deixaram de render ~' + brl(perdido) + ' de cashback.', aba: 'parcelas' });
  }
  // investimentos
  const reserva = db.Aporte_Reserva.length ? Number(db.Aporte_Reserva[db.Aporte_Reserva.length - 1]['Reserva depois']) : 0, metaRes = Number(db.cfg.meta_reserva) || 0;
  if (metaRes && reserva < metaRes) invest.push({ t: 'Complete a reserva de emergência primeiro', d: 'Faltam ' + brl(metaRes - reserva) + '. Ela fica em renda fixa com liquidez diária e protege as metas de longo prazo de resgates forçados.', aba: 'investir' });
  const sobra3 = ([ant, ant2, ant3].reduce((s, m) => s + somaV(lancMes(m, 'Entrada')) - somaV(lancMes(m, 'Saída')), 0)) / 3;
  const aporte = Number(db.cfg.aporte_mensal) || 0;
  if (sobra3 > aporte * 1.15 && sobra3 > 200) invest.push({ t: 'Dá para aportar mais', d: 'Nos últimos 3 meses sobraram em média ' + brl(sobra3) + ' por mês, e o aporte planejado é ' + brl(aporte) + '. Subir o aporte para ' + brl(Math.floor(sobra3 * 0.8 / 50) * 50) + ' acelera as metas.', aba: 'investir' });
  else if (aporte && sobra3 < aporte * 0.8) invest.push({ t: 'O aporte planejado está acima do que sobra', d: 'Sobraram em média ' + brl(sobra3) + ' por mês, para um aporte de ' + brl(aporte) + '. Corte gastos variáveis ou ajuste a meta de aporte para algo que você consiga manter.', aba: 'investir' });
  if (HOJE.getDate() >= 10 && aporte && !db.Aporte_Reserva.some(a => mesDe(a['Mês']) === MES)) invest.push({ t: 'Registre o aporte de ' + rotuloMes(MES), d: 'Aportar logo depois do salário evita que o dinheiro vire gasto.', aba: 'investir' });
  try {
    analisarMetas().filter(a => a.status === 'atrasada').slice(0, 2).forEach(a => invest.push({ t: a.m['Meta'] + ' está atrasada', d: 'Ela recebe ' + brl(a.recebe) + ' por mês e precisaria de ' + brl(a.precisa) + ' para chegar a ' + brl(a.alvo) + ' no prazo. Aumente o % do aporte dela, estenda o prazo ou reveja o valor.', aba: 'investir' }));
    const cart = carteiraAtual();
    if (cart.total && cart.pesos[cart.maior] >= 60) invest.push({ t: Math.round(cart.pesos[cart.maior]) + '% da carteira está em ' + cart.maior, d: 'Concentração alta aumenta o risco. Direcione os próximos aportes para as classes que faltam no seu perfil (veja Investimentos).', aba: 'investir' });
  } catch (e) { /* sem carteira */ }
  const parcAb = calcular().parcelas[somarMeses(MES, 1)] || 0, teto = Number(db.cfg.teto_parcelas) || 0;
  if (teto && parcAb > teto * 0.8) invest.push({ t: 'Parcelas perto do teto', d: 'O mês que vem já tem ' + brl(parcAb) + ' em parcelas (teto ' + brl(teto) + '). Evite parcelar coisas novas para não travar o aporte.', aba: 'parcelas' });
  return { custos: custos.slice(0, 5), invest: invest.slice(0, 5) };
}
function agruparSimples(lista) { const r = {}; lista.forEach(l => { const k = l['Categoria'] || '(sem categoria)'; r[k] = (r[k] || 0) + Number(l['Valor']); }); return r; }

// ------------------------------------------------------------ menu do topo: avisos, perfil e Assessor
let painelAberto = null;   // 'avisos' | 'perfil' | 'assessor' | null

function iniciais() { const n = String(db.cfg.nome || '').trim(); return n ? n.split(/\s+/).map(p => p[0]).slice(0, 2).join('').toUpperCase() : '👤'; }
function avatarHtml(cls) { return db.cfg.foto ? `<img src="${esc(db.cfg.foto)}" alt="" class="${cls}">` : `<span class="${cls} sem-foto">${esc(iniciais())}</span>`; }

function desenharTopo() {
  const box = document.getElementById('topo-acoes');
  if (!box || !db) return;
  const nl = avisosNaoLidos(gerarAvisos()).length;
  box.innerHTML = `<button class="icone-btn" id="btn-avisos" aria-label="Central de avisos${nl ? ', ' + nl + ' novo(s)' : ''}" title="Central de avisos">🔔${nl ? `<span class="badge">${nl > 9 ? '9+' : nl}</span>` : ''}</button>
    <button class="icone-btn perfil-btn" id="btn-perfil" aria-label="Menu do perfil" title="Perfil">${avatarHtml('av-mini')}</button>`;
}

function htmlAvisos() {
  const av = gerarAvisos(), lidos = new Set(db.AvisosLidos);
  const ord = { erro: 0, aviso: 1, ok: 2, info: 3 };
  av.sort((a, b) => (lidos.has(a.id) ? 1 : 0) - (lidos.has(b.id) ? 1 : 0) || ord[a.nivel] - ord[b.nivel]);
  return `<div class="pf-cab"><b>Central de avisos</b>${av.some(a => !lidos.has(a.id)) ? '<button class="btn fantasma peq" data-av="lertodos">Marcar todos como lidos</button>' : ''}</div>
    <div class="av-lista">${av.map(a => `<button class="av-item ${lidos.has(a.id) ? 'lido' : ''} n-${a.nivel}" data-av="abrir" data-id="${esc(a.id)}" data-ir="${esc(a.aba)}"><span class="av-ic">${ICONES_AVISO[a.tipo] || '•'}</span><span><b>${esc(a.titulo)}</b><span class="nota">${esc(a.texto)}</span></span></button>`).join('') || '<p class="nota" style="padding:8px">Nada por aqui. Eu aviso sobre vencimentos, limites, compras, preços que baixaram e metas atingidas.</p>'}</div>`;
}

function htmlPerfil() {
  const nl = avisosNaoLidos(gerarAvisos()).length;
  return `<div class="pf-topo">${avatarHtml('av-grande')}<div><b>${esc(db.cfg.nome || 'Seu nome')}</b><div class="nota">${esc(db.cfg.email || 'sem e-mail')}</div><div class="nota">Perfil investidor: ${esc(db.cfg.perfil || 'Moderado')}</div></div></div>
    <button class="pf-item" data-pf="avisos">🔔 Central de avisos ${nl ? `<span class="badge-inline">${nl}</span>` : ''}</button>
    <details class="pf-sec"><summary>👤 Perfil e foto</summary>
      <label>Nome</label><input id="pf-nome" value="${esc(db.cfg.nome || '')}">
      <label>E-mail para avisos</label><input id="pf-email" type="email" value="${esc(db.cfg.email || '')}">
      <label>Perfil de investidor</label><select id="pf-perfil">${['Conservador', 'Moderado', 'Arrojado'].map(p => `<option ${p === db.cfg.perfil ? 'selected' : ''}>${p}</option>`).join('')}</select>
      <div class="linha" style="margin-top:8px"><label class="btn sec peq" style="margin:0">Trocar foto<input type="file" id="pf-foto" accept="image/*" hidden></label>${db.cfg.foto ? '<button class="btn sec peq" data-pf="sem-foto">Tirar foto</button>' : ''}<button class="btn peq" data-pf="salvar-perfil">Salvar perfil</button></div>
    </details>
    <details class="pf-sec"><summary>ℹ️ Informações</summary>
      <p class="nota">Assessor Financeiro, versão 01 (arquivo para testes).<br>${db.Lancamentos.length} lançamentos, ${db.Fixos.length} fixos, ${db.Compras_Futuras.length} itens no Buyer, ${(db.Carteira || []).length} investimentos.<br>Último salvamento: ${db.salvoEm ? dataBR(db.salvoEm.slice(0, 10)) + ' às ' + hhmm(new Date(db.salvoEm)) : 'ainda não salvo'}.<br>Seus dados ficam guardados neste navegador. Use Cadastro › Baixar backup para ter uma cópia.</p>
    </details>
    <details class="pf-sec"><summary>🔒 Login e segurança</summary>
      <p class="nota">Este arquivo não tem login: ele abre direto neste navegador. Para ninguém abrir no seu computador, defina um PIN; ele será pedido ao abrir o app e depois de "Sair". O PIN só tranca a tela, os dados não ficam criptografados.</p>
      ${db.cfg.pin_hash ? '<p class="nota"><b>PIN ativo.</b></p><button class="btn sec peq" data-pf="tirar-pin">Remover PIN</button>' : '<label>Novo PIN (4 a 8 números)</label><input id="pf-pin" inputmode="numeric" type="password" maxlength="8" autocomplete="new-password"><button class="btn sec peq" data-pf="pin" style="margin-top:6px">Definir PIN</button>'}
    </details>
    <button class="pf-item sair" data-pf="sair">↪ Sair</button>`;
}

function htmlAssessor() {
  const d = dicasAssessor();
  const bloco = (tit, lista) => `<h3 class="as-tit">${tit}</h3>${lista.map(x => `<div class="dica"><b>${esc(x.t)}</b><p>${esc(x.d)}</p><button class="btn fantasma peq" data-ir2="${x.aba}">Ver</button></div>`).join('') || '<p class="nota">Nada importante agora. Continue assim!</p>'}`;
  return `<div class="pf-cab"><b>💡 Assessor</b><button class="btn sec peq" data-fechar="1">Fechar</button></div>
    <p class="nota" style="margin-top:0">Dicas calculadas com os seus lançamentos, metas e carteira de hoje.</p>
    ${bloco('Para gastar melhor', d.custos)}${bloco('Para investir melhor', d.invest)}`;
}

function abrirPainel(qual) {
  painelAberto = painelAberto === qual ? null : qual;
  let el = document.getElementById('painel-flut');
  if (!painelAberto) { if (el) el.hidden = true; return; }
  if (!el) { el = document.createElement('div'); el.id = 'painel-flut'; document.body.appendChild(el); }
  el.className = 'painel-flut ' + painelAberto;
  el.innerHTML = painelAberto === 'avisos' ? htmlAvisos() : painelAberto === 'perfil' ? htmlPerfil() : htmlAssessor();
  el.hidden = false;
}
function fecharPainel() { painelAberto = null; const el = document.getElementById('painel-flut'); if (el) el.hidden = true; }
function irPara(aba) { fecharPainel(); if (aba === 'cadastro' && planAtual === 'Parcelas') planAtual = 'Lancamentos'; abaAtual = aba; render(); window.scrollTo(0, 0); }

function hashPin(pin) {
  let h = 2166136261;
  const s = 'assessor-v01|' + pin;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h.toString(36);
}

function bloquear() {
  fecharPainel();
  let el = document.getElementById('tela-bloqueio');
  if (!el) { el = document.createElement('div'); el.id = 'tela-bloqueio'; document.body.appendChild(el); }
  el.innerHTML = `<div class="card bloq-caixa">${avatarHtml('av-grande')}<h2>${db.cfg.nome ? 'Olá, ' + esc(db.cfg.nome) : 'Assessor Financeiro'}</h2>
    ${db.cfg.pin_hash ? '<label for="bl-pin">Digite seu PIN</label><input id="bl-pin" type="password" inputmode="numeric" maxlength="8" autocomplete="current-password"><div id="bl-msg" class="nota" style="min-height:18px"></div><button class="btn" id="bl-entrar" style="width:100%">Entrar</button>' : '<p class="nota">Você saiu. Seus dados ficaram salvos neste navegador.</p><button class="btn" id="bl-entrar" style="width:100%">Entrar</button>'}</div>`;
  el.hidden = false;
  document.body.classList.add('bloqueado');
  const i = document.getElementById('bl-pin'); if (i) i.focus();
}
function tentarEntrar() {
  const i = document.getElementById('bl-pin');
  if (db.cfg.pin_hash && (!i || hashPin(i.value) !== db.cfg.pin_hash)) { const m = document.getElementById('bl-msg'); if (m) m.textContent = 'PIN incorreto.'; if (i) { i.value = ''; i.focus(); } return; }
  document.getElementById('tela-bloqueio').hidden = true;
  document.body.classList.remove('bloqueado');
  render();
}

function redimensionarFoto(file) {
  return new Promise((ok, falha) => {
    const r = new FileReader();
    r.onerror = () => falha(new Error('não deu para ler a imagem'));
    r.onload = () => {
      const img = new Image();
      img.onerror = () => falha(new Error('formato de imagem não suportado'));
      img.onload = () => {
        const t = 160, cv = document.createElement('canvas');
        cv.width = t; cv.height = t;
        const s = Math.min(img.width, img.height);
        cv.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, t, t);
        ok(cv.toDataURL('image/jpeg', 0.85));
      };
      img.src = r.result;
    };
    r.readAsDataURL(file);
  });
}

document.addEventListener('click', e => {
  const t = e.target.closest('button, summary');
  if (t && t.id === 'bl-entrar') { tentarEntrar(); return; }
  if (t && t.id === 'btn-avisos') { abrirPainel('avisos'); return; }
  if (t && t.id === 'btn-perfil') { abrirPainel('perfil'); return; }
  if (t && t.id === 'btn-assessor') { abrirPainel('assessor'); return; }
  const fl = document.getElementById('painel-flut');
  if (painelAberto && fl && !fl.contains(e.target)) { fecharPainel(); return; }
  if (!t || !fl || !fl.contains(t)) return;
  if (t.dataset.fechar) fecharPainel();
  else if (t.dataset.ir2) irPara(t.dataset.ir2);
  else if (t.dataset.av === 'lertodos') { marcarLidos(gerarAvisos().map(a => a.id)); abrirPainel('avisos'); abrirPainel('avisos'); desenharTopo(); }
  else if (t.dataset.av === 'abrir') { marcarLidos([t.dataset.id]); desenharTopo(); irPara(t.dataset.ir); }
  else if (t.dataset.pf === 'avisos') { painelAberto = null; abrirPainel('avisos'); }
  else if (t.dataset.pf === 'salvar-perfil') {
    const nome = document.getElementById('pf-nome').value.trim(), email = document.getElementById('pf-email').value.trim();
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { avisoRapido('E-mail inválido.'); return; }
    if (contemNumeroSensivel(nome)) { avisoRapido('Não digite números de documento no nome.'); return; }
    db.cfg.nome = nome; db.cfg.email = email; db.cfg.perfil = document.getElementById('pf-perfil').value;
    guardar(); desenharTopo(); render(); painelAberto = null; abrirPainel('perfil'); avisoRapido('Perfil atualizado.');
  }
  else if (t.dataset.pf === 'sem-foto') { delete db.cfg.foto; guardar(); desenharTopo(); painelAberto = null; abrirPainel('perfil'); }
  else if (t.dataset.pf === 'pin') {
    const v = document.getElementById('pf-pin').value;
    if (!/^\d{4,8}$/.test(v)) { avisoRapido('O PIN precisa ter de 4 a 8 números.'); return; }
    db.cfg.pin_hash = hashPin(v); guardar(); painelAberto = null; abrirPainel('perfil'); avisoRapido('PIN definido. Ele será pedido ao abrir o app.');
  }
  else if (t.dataset.pf === 'tirar-pin') { if (!confirmar('Remover o PIN?')) return; delete db.cfg.pin_hash; guardar(); painelAberto = null; abrirPainel('perfil'); }
  else if (t.dataset.pf === 'sair') { Promise.resolve(typeof salvarTudo === 'function' ? salvarTudo() : null).then(bloquear); }
});
document.addEventListener('change', e => {
  if (e.target.id !== 'pf-foto') return;
  const f = e.target.files[0];
  if (!f) return;
  if (!/^image\//.test(f.type)) { avisoRapido('Escolha uma imagem.'); return; }
  redimensionarFoto(f).then(url => { db.cfg.foto = url; guardar(); desenharTopo(); painelAberto = null; abrirPainel('perfil'); }).catch(x => avisoRapido('Foto: ' + x.message + '.'));
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && painelAberto) fecharPainel();
  if (e.key === 'Enter' && e.target.id === 'bl-pin') tentarEntrar();
});

// o topo e o botão Assessor acompanham cada render
const renderV4 = render;
render = function () {
  renderV4();
  desenharTopo();
  if (painelAberto === 'avisos' || painelAberto === 'assessor') { const p = painelAberto; painelAberto = null; abrirPainel(p); }
};

// monta o topo: tira "Recomeçar exemplo" e põe avisos + perfil; botão flutuante do Assessor
(function () {
  const r = document.getElementById('resetar');
  if (r) r.remove();
  const sub = document.querySelector('.topo .sub');
  if (sub) sub.textContent = 'versão 01';
  const box = document.createElement('div');
  box.id = 'topo-acoes';
  box.className = 'topo-acoes';
  document.querySelector('.topo').appendChild(box);
  const b = document.createElement('button');
  b.id = 'btn-assessor'; b.className = 'btn-assessor'; b.innerHTML = '💡 <span>Assessor</span>'; b.title = 'Dicas para gastar e investir melhor';
  document.body.appendChild(b);
})();

/* ===== Versão 01, etapa 2: Buyer ===== */

// ------------------------------------------------------------ 3.5 campos novos na lista de desejos
CAMPOS_WISH.splice(CAMPOS_WISH.length - 1, 0,
  { nome: 'Parcelas desejadas', tipo: 'inteiro', min: 1, max: 24, rotulo: 'Quero parcelar em (x)' },
  { nome: 'Data prevista', tipo: 'data', rotulo: 'Data prevista da compra (opcional)' },
  { nome: 'Frete (R$)', tipo: 'moeda', rotulo: 'Frete (R$, vazio ou 0 = grátis)' },
  { nome: 'Busca diária', tipo: 'lista', opcoes: ['Sim', 'Não'], padrao: 'Sim', rotulo: 'Pesquisar preço todo dia' });
FORMULARIOS.configuracoes.campos.push({ nome: 'orcamento_compras', rotulo: 'Quanto quero gastar com compras do Buyer por mês (R$)', tipo: 'moeda' });

const migrarB = migrar;
migrar = function () {
  migrarB();
  db.Compras_Futuras.forEach(c => { if (!c['Busca diária']) c['Busca diária'] = 'Sim'; });
  if (db.cfg.orcamento_compras === undefined) db.cfg.orcamento_compras = '';
};

/** Parcelas desejadas viram o número de parcelas da simulação (até o limite sem juros da loja). */
const opcoesPagamentoV0 = opcoesPagamento;
opcoesPagamento = function (preco, item, dIni, dFim, carga) {
  const d = Number(item['Parcelas desejadas']);
  if (!d) return opcoesPagamentoV0(preco, item, dIni, dFim, carga);
  const sj = Number(item['Sem juros até']) || 1;
  const ops = opcoesPagamentoV0(preco, Object.assign({}, item, { 'Sem juros até': Math.max(1, Math.min(d, sj)) }), dIni, dFim, carga);
  if (d > sj) ops.forEach(o => { if (o.tipo === 'cartao') o.notas.push('você quer ' + d + 'x, mas sem juros só até ' + sj + 'x'); });
  return ops;
};

/** Frete entra no preço: compara ofertas pelo total (preço + frete). */
melhorOferta = function (c) {
  const freteItem = Number(c['Frete (R$)']) || 0;
  const base = Number(c['Valor estimado']) || 0;
  const baseTot = base ? arred2(base + freteItem) : 0;
  const ofs = (c['Ofertas'] || []).filter(o => Number(o.preco) > 0)
    .map(o => Object.assign({}, o, { frete: o.frete === undefined || o.frete === '' ? freteItem : Number(o.frete) || 0 }))
    .map(o => Object.assign(o, { total: arred2(Number(o.preco) + o.frete) })).sort((a, b) => a.total - b.total);
  if (ofs.length && (!baseTot || ofs[0].total < baseTot)) return { preco: ofs[0].total, loja: ofs[0].loja, link: ofs[0].link, economia: baseTot ? arred2(baseTot - ofs[0].total) : 0, frete: ofs[0].frete };
  return baseTot ? { preco: baseTot, loja: c['Onde comprar'] || dominio(c['Link']), link: c['Link'] || '', economia: 0, frete: freteItem } : null;
};

// frete por oferta: guarda o valor antes do clique original e aplica depois
let freteOfertaPend = null;
document.addEventListener('click', e => {
  const t = e.target.closest && e.target.closest('[data-bx="add-oferta"]');
  if (!t) return;
  const box = t.closest('[data-oferta]'), f = box && box.querySelector('[name="frete"]');
  freteOfertaPend = f && f.value.trim() !== '' ? { idx: Number(t.dataset.idx), n: (db.Compras_Futuras[Number(t.dataset.idx)]['Ofertas'] || []).length, v: parseValorBR(f.value) } : null;
}, true);
document.addEventListener('click', () => {
  if (!freteOfertaPend) return;
  const p = freteOfertaPend; freteOfertaPend = null;
  const ofs = db.Compras_Futuras[p.idx] && db.Compras_Futuras[p.idx]['Ofertas'];
  if (ofs && ofs.length > p.n && !isNaN(p.v) && p.v >= 0) { ofs[ofs.length - 1].frete = arred2(p.v); guardar(); render(); }
});

// ------------------------------------------------------------ 3.3 sugestão de compras dentro do orçamento
const ORDEM_URG = u => URGENCIAS.indexOf(u);

/**
 * Encaixa o máximo de itens possível em cada mês, sem passar do orçamento de compras.
 * Ordem: urgência, depois o mais barato primeiro (cabe mais coisa). Para cada item tenta, a partir do mês
 * recomendado (ou da data prevista), a forma de pagamento de menor custo efetivo (cashback, desconto Pix,
 * parcelas sem juros, frete) cujas parcelas cabem no orçamento e no limite livre do cartão.
 */
// sugestaoCompras: ver v02.js (planoBuyer)

// htmlSugestao: ver v02.js

// ------------------------------------------------------------ 3.1, 3.2, 3.4, 3.6, 3.7 calendário por semana, mês e ano
let buyerVista = 'semana';
let buyerMesRef = MES;

/** O que está previsto em um dia: fixos (contas), vencimentos de fatura, datas comerciais e compras sugeridas. */
function previstosDoDia(d, recs, sug) {
  const k = diaChave(d), mes = mesChave(d), r = [];
  eventosEntre(d, d).forEach(e => r.push({ cls: 'ev', txt: e.nome, tit: e.dica }));
  cartoesAtivos().forEach(c => {
    const dv = Math.min(Number(c['Dia vencimento']) || 0, diasNoMes(d.getFullYear(), d.getMonth() + 1));
    if (dv === d.getDate()) { const v = faturaCartao(c['Cartão'], mes).total; r.push({ cls: 'fecha', txt: 'vence ' + c['Cartão'] + (v ? ' ' + brl(v) : ''), tit: 'Vencimento da fatura' }); }
    if (Number(c['Dia fechamento']) === d.getDate()) r.push({ cls: 'fecha', txt: 'fecha ' + c['Cartão'], tit: 'Fecha a fatura: a partir de amanhã a compra cai na fatura seguinte' });
  });
  db.Fixos.filter(f => f['Tipo'] === 'Saída' && fixoAtivoNoMes(f, mes) && diaDoFixo(f, mes) === d.getDate() && !ehCartao(f['Conta/Cartão'])).forEach(f => {
    if (d >= hoje0() || !db.Lancamentos.some(l => l['Fixo ref'] === chaveFixo(f, mes))) r.push({ cls: 'fixo', txt: f['Descrição'] + ' ' + brl(f['Valor']), tit: 'Conta fixa prevista' });
  });
  (sug ? sug.plano : []).forEach(p => { const dc = p.op.dia || parseData(p.r.item['Data prevista']) || p.r.data; if (dc && diaChave(dc) === k) r.push({ cls: 'compra', txt: 'comprar ' + p.r.item['Item'], tit: brl(p.op.valorPago) + ' no ' + p.op.forma }); });
  return r;
}

function calendarioMensal(recs) {
  const sug = sugestaoCompras(recs);
  const p = buyerMesRef.split('-').map(Number);
  const prim = new Date(p[0], p[1] - 1, 1), ini = addDias(prim, -((prim.getDay() + 6) % 7));
  const dias = [];
  for (let d = ini; dias.length < 42; d = addDias(d, 1)) dias.push(d);
  while (dias.length > 35 && dias[dias.length - 7].getMonth() !== p[1] - 1) dias.splice(dias.length - 7, 7);
  const saidas = db.Lancamentos.filter(l => l['Tipo'] === 'Saída');
  const porDia = {};
  saidas.forEach(l => { const k = diaChave(parseData(l['Data'])); porDia[k] = arred2((porDia[k] || 0) + Number(l['Valor'])); });
  const hjK = diaChave(HOJE);
  const totMes = somaV(saidas.filter(l => mesDe(l['Data']) === buyerMesRef));
  const fxMes = arred2(db.Fixos.filter(f => f['Tipo'] === 'Saída' && fixoAtivoNoMes(f, buyerMesRef) && !db.Lancamentos.some(l => l['Fixo ref'] === chaveFixo(f, buyerMesRef))).reduce((s, f) => s + Number(f['Valor']), 0));
  const compMes = arred2(sug.plano.filter(x => x.m === buyerMesRef).reduce((s, x) => s + x.op.valorPago, 0));
  const sel = parseData(diaSel);
  const selPrev = sel ? previstosDoDia(sel, recs, sug) : [];
  const selLanc = saidas.filter(l => l['Data'] === diaSel);
  return `<div class="card">
    <div class="semana-nav">
      <span class="rotulo">${MESES_LONGOS[p[1] - 1][0].toUpperCase() + MESES_LONGOS[p[1] - 1].slice(1)} de ${p[0]}</span>
      <button class="btn sec peq" data-mnav="-12" aria-label="Ano anterior">« ano</button>
      <button class="btn sec peq" data-mnav="-1" aria-label="Mês anterior">‹ Anterior</button>
      <button class="btn sec peq" data-mnav="0">Hoje</button>
      <button class="btn sec peq" data-mnav="1" aria-label="Próximo mês">Próximo ›</button>
      <button class="btn sec peq" data-mnav="12" aria-label="Próximo ano">ano »</button>
    </div>
    <div class="totais-filtro"><span>Já lançado no mês <b>${brl(totMes)}</b></span><span>Fixos ainda a lançar <b>${brl(fxMes)}</b></span><span>Compras sugeridas <b>${brl(compMes)}</b></span><span>Previsto no mês <b>${brl(totMes + fxMes + compMes)}</b></span></div>
    <div class="tabela"><div class="cal-mes">
      ${['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'].map(d => `<div class="cm-cab">${d}</div>`).join('')}
      ${dias.map(d => {
        const k = diaChave(d), fora = d.getMonth() !== p[1] - 1, prev = previstosDoDia(d, recs, sug), v = porDia[k] || 0;
        return `<button class="cm-dia ${fora ? 'fora' : ''} ${k === hjK ? 'hoje' : ''} ${k === diaSel ? 'sel' : ''} ${d > hoje0() ? 'futuro' : ''}" data-dia2="${k}">
          <span class="cm-num">${d.getDate()}</span>${v ? `<span class="cm-tot">${brl(v)}</span>` : ''}
          ${prev.slice(0, 3).map(x => `<span class="marca ${x.cls}" title="${esc(x.tit)}">${esc(x.txt)}</span>`).join('')}${prev.length > 3 ? `<span class="nota">+${prev.length - 3}</span>` : ''}
        </button>`;
      }).join('')}
    </div></div>
    <div class="detalhe-dia"><b>${sel ? DIAS_SEMANA[sel.getDay()] + ', ' + dataBR(diaSel) : ''}</b>
      ${selLanc.map(l => `<div class="lin"><span class="bolinha" style="background:${corCartao(l['Conta/Cartão'])}"></span><span class="desc">${esc(l['Descrição'])} <span class="nota">${esc(l['Categoria'])}${l['Parcela'] ? ' · parcela ' + esc(l['Parcela']) : ''}</span></span><span class="nota">${esc(l['Conta/Cartão'])}</span><b>${brl(l['Valor'])}</b></div>`).join('')}
      ${selPrev.map(x => `<div class="lin"><span class="marca ${x.cls}">${esc(x.cls === 'ev' ? 'data comercial' : x.cls === 'compra' ? 'sugestão' : x.cls === 'fixo' ? 'fixo' : 'cartão')}</span><span class="desc">${esc(x.txt)}</span><span class="nota">${esc(x.tit)}</span></div>`).join('')}
      ${!selLanc.length && !selPrev.length ? '<p class="nota">Nada neste dia.</p>' : ''}
    </div>
    <p class="nota">Valores nos dias: saídas já lançadas (as parcelas futuras aparecem no dia de cada uma). Etiquetas: datas comerciais, fechamento e vencimento dos cartões, contas fixas e as compras sugeridas pelo Buyer.</p>
  </div>`;
}

const calendarioSemanalV0 = calendarioSemanal;
calendarioSemanal = function (recs) {
  const topo = `<div class="linha" style="justify-content:space-between;margin:16px 0 8px"><h3 style="font-size:15px;margin:0">Calendário</h3>
    <div class="seg">${[['semana', 'Semana'], ['mes', 'Mês']].map(([v, n]) => `<button type="button" data-bvista="${v}" class="${buyerVista === v ? 'ativo t-Transferência' : ''}">${n}</button>`).join('')}</div></div>`;
  if (buyerVista === 'mes') return topo + calendarioMensal(recs);
  const fimSem = addDias(semanaIni, 6);
  return topo + calendarioSemanalV0(recs)
    .replace(/(<span class="rotulo">Semana de [^<]*)<\/span>/, (x, a) => a + (fimSem.getFullYear() !== HOJE.getFullYear() ? ' de ' + fimSem.getFullYear() : '') + '</span>')
    .replace('<button class="btn sec peq" data-sem="-1"', '<button class="btn sec peq" data-sem="-52" aria-label="Ano anterior">« ano</button><button class="btn sec peq" data-sem="-1"')
    .replace('Próxima ›</button>', 'Próxima ›</button><button class="btn sec peq" data-sem="4" aria-label="Avançar 4 semanas">+4 sem</button><button class="btn sec peq" data-sem="52" aria-label="Próximo ano">ano »</button>');
};

function proximosVencimentos() {
  const hj = hoje0(), fim = addDias(hj, 10), r = [];
  cartoesAtivos().forEach(k => { const v = vencimentoProximo(k); if (v && v.data <= fim) r.push({ d: v.data, txt: 'Fatura ' + k['Cartão'], v: v.valor, cor: corCartao(k['Cartão']) }); });
  [MES, somarMeses(MES, 1)].forEach(m => fixosDoMes(m, 'Saída').forEach(x => {
    const p = m.split('-').map(Number), d = new Date(p[0], p[1] - 1, x.dia);
    if (d >= hj && d <= fim && !ehCartao(x.f['Conta/Cartão'])) r.push({ d, txt: x.f['Descrição'], v: x.valor, cor: COR_CONTAS });
  }));
  return r.sort((a, b) => a.d - b.d);
}

const telaBuyerV0 = telaBuyer;
telaBuyer = function () {
  const recs = planoBuyer();
  const venc = proximosVencimentos();
  const s = sugestaoCompras(recs);
  const orc = s.orc, usoMes = s.uso[MES] || 0;
  let html = telaBuyerV0();
  const kpiOrc = `<div class="kpi"><div class="rot">Limite de parcelas e compras em ${rotuloMes(MES)}</div><div class="val ${orc && usoMes > orc ? 'neg' : ''}">${orc ? brl(orc - usoMes) : '—'}</div><div class="det">${orc ? 'livre de ' + brl(orc) + ' · ' + brl(usoMes) + ' já usado (parcelas + compras)' : 'defina seu limite por mês abaixo'}</div>${orc ? `<div class="mini-barra"><div style="width:${Math.min(100, usoMes / orc * 100)}%"></div></div>` : ''}</div>`;
  html = html.replace('<div class="kpi"><div class="rot">Lista de desejos</div>', kpiOrc + '<div class="kpi"><div class="rot">Lista de desejos</div>');
  const vencHtml = `<div class="card secao venc-faixa"><h2 style="margin:0 0 8px">Vencimentos dos próximos 10 dias</h2>${venc.length ? `<div class="venc-lista">${venc.map(v => { const dd = difDias(hoje0(), v.d); return `<div class="venc ${dd <= 2 ? 'urgente' : ''}"><span class="bolinha" style="background:${v.cor}"></span><span><b>${esc(v.txt)}</b><span class="nota">${dd === 0 ? 'hoje' : dd === 1 ? 'amanhã' : dm(v.d) + ' (' + dd + ' dias)'}</span></span><b>${brl(v.v)}</b></div>`; }).join('')}</div>` : '<p class="nota">Nada vence nos próximos 10 dias.</p>'}</div>`;
  html = html.replace('<h3 class="secao" style="font-size:15px">Calendário da semana</h3>', vencHtml + htmlSugestao(recs));
  // lista de desejos: importar e exportar preços da busca diária
  html = html.replace('<div class="wish">', `<div class="linha" style="margin-bottom:10px"><span class="nota">Busca diária ligada em ${db.Compras_Futuras.filter(c => (c['Status'] || 'Planejada') === 'Planejada' && c['Busca diária'] !== 'Não').length} item(ns).</span><button class="btn sec peq" data-bx2="exp-busca">Baixar lista para a busca</button><label class="btn sec peq" style="margin:0;font-weight:600">Importar preços<input type="file" id="imp-precos" accept=".json,application/json" hidden></label></div><div class="wish">`);
  return html;
};

// card do item: data prevista, parcelas desejadas, busca diária e frete na oferta
const cardItemV4 = cardItem;
cardItem = function (r) {
  const it = r.item;
  const extras = [];
  if (it['Data prevista']) extras.push('previsto para ' + dataBR(it['Data prevista']));
  if (Number(it['Parcelas desejadas'])) extras.push('quer em ' + it['Parcelas desejadas'] + 'x');
  if (r.oferta && r.oferta.frete) extras.push('frete ' + brl(r.oferta.frete) + ' incluso');
  else if (r.oferta && it['Tipo item'] !== 'Serviço') extras.push('frete grátis');
  extras.push(it['Busca diária'] === 'Não' ? 'busca diária desligada' : '🔎 busca diária');
  return cardItemV4(r)
    .replace('<div class="preco">', `<div class="nota item-extras">${extras.map(esc).join(' · ')}</div><div class="preco">`)
    .replace('<div><label>Preço</label><input name="preco" inputmode="decimal" placeholder="0,00"></div>', '<div><label>Preço</label><input name="preco" inputmode="decimal" placeholder="0,00"></div><div><label>Frete</label><input name="frete" inputmode="decimal" placeholder="0 = grátis"></div>')
    .replace(`<button class="btn sec peq" data-bx="excluir" data-idx="${r.idx}">Excluir</button>`, `<button class="btn sec peq" data-bx="excluir" data-idx="${r.idx}">Excluir</button><button class="btn sec peq" data-bx2="busca" data-idx="${r.idx}" title="Liga ou desliga a pesquisa diária de preço deste item">${it['Busca diária'] === 'Não' ? 'Ligar busca' : 'Desligar busca'}</button>`);
};

/** Arquivo de preços: { "precos": [ { "item": "Airfryer", "loja": "Magalu", "preco": 499.9, "frete": 0, "link": "https://...", "data": "2026-12-03" } ] } */
function importarPrecos(txt) {
  const j = JSON.parse(txt);
  const lista = Array.isArray(j) ? j : j.precos;
  if (!Array.isArray(lista)) throw new Error('o arquivo não tem a lista "precos"');
  let n = 0, ign = 0;
  lista.forEach(p => {
    const it = db.Compras_Futuras.find(c => normalizarTexto(c['Item']) === normalizarTexto(p.item));
    const preco = Number(p.preco);
    if (!it || !(preco > 0)) { ign++; return; }
    it['Ofertas'] = it['Ofertas'] || [];
    const link = linkSeguro(p.link), data = String(p.data || diaChave(HOJE)).slice(0, 10);
    if (it['Ofertas'].some(o => o.loja === p.loja && Number(o.preco) === preco && o.data === data)) { ign++; return; }
    it['Ofertas'].push({ loja: String(p.loja || dominio(link) || 'loja').slice(0, 60), preco: arred2(preco), frete: p.frete === undefined ? undefined : arred2(Number(p.frete) || 0), link, data, busca: true });
    it['Ofertas'] = it['Ofertas'].slice(-15);
    n++;
  });
  return { n, ign };
}

document.addEventListener('click', e => {
  if (abaAtual !== 'buyer') return;
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.bvista) { buyerVista = t.dataset.bvista; if (buyerVista === 'mes') buyerMesRef = mesDe(diaSel) || MES; render(); return; }
  if (t.dataset.mnav !== undefined) { const n = Number(t.dataset.mnav); buyerMesRef = n === 0 ? MES : somarMeses(buyerMesRef, n); diaSel = n === 0 ? diaChave(HOJE) : buyerMesRef + '-01'; render(); return; }
  if (t.dataset.dia2) { diaSel = t.dataset.dia2; if (mesDe(diaSel) !== buyerMesRef) buyerMesRef = mesDe(diaSel); render(); return; }
  const a = t.dataset.bx2;
  if (!a) return;
  if (a === 'orc') {
    const v = parseValorBR(document.getElementById('orc-compras').value || '0');
    if (isNaN(v) || v < 0) { avisoRapido('Informe um valor válido.'); return; }
    db.cfg.orcamento_compras = arred2(v); guardar(); render();
    const c = document.getElementById('card-sugestao'); if (c) c.scrollIntoView({ block: 'nearest' });
  } else if (a === 'busca') {
    const it = db.Compras_Futuras[Number(t.dataset.idx)]; it['Busca diária'] = it['Busca diária'] === 'Não' ? 'Sim' : 'Não'; guardar(); render();
  } else if (a === 'exp-busca') {
    const itens = db.Compras_Futuras.filter(c => (c['Status'] || 'Planejada') === 'Planejada' && c['Busca diária'] !== 'Não').map(c => ({
      item: c['Item'], observacao: c['Observação'] || '', preco_referencia: Number(c['Valor estimado']) || null, preco_alvo: Number(c['Preço alvo']) || null, link: c['Link'] || '',
      menor_preco_visto: (c['Ofertas'] || []).reduce((m, o) => Math.min(m, Number(o.preco) || Infinity), Infinity)
    })).map(x => Object.assign(x, { menor_preco_visto: isFinite(x.menor_preco_visto) ? x.menor_preco_visto : null }));
    baixar('buyer-lista-busca.json', JSON.stringify({ gerado_em: diaChave(HOJE), itens }, null, 1), 'application/json');
  }
});
document.addEventListener('change', e => {
  if (e.target.id !== 'imp-precos') return;
  const f = e.target.files[0];
  if (!f) return;
  f.text().then(txt => {
    try { const r = importarPrecos(txt); guardar(); buyerMsg = { ok: true, topo: true, texto: [r.n + ' preço(s) importado(s)' + (r.ign ? ', ' + r.ign + ' ignorado(s) (item não encontrado ou repetido)' : '') + '. Veja os avisos no sino.'] }; }
    catch (x) { buyerMsg = { ok: false, topo: true, texto: ['Não deu para importar: ' + x.message] }; }
    render(); window.scrollTo(0, 0);
  });
});
/* ===== Versão 01, etapa 2: Investimentos ===== */
let invSel = '';                 // '' = carteira toda, ou o nome de um ativo
let chatModoSel = false, chatSel = new Set();

function reservaAtual() { return db.Aporte_Reserva.length ? Number(db.Aporte_Reserva[db.Aporte_Reserva.length - 1]['Reserva depois']) : 0; }

/** Guarda uma foto da carteira por mês (o histórico começa a ser gravado a partir da versão 01). */
function fotografarCarteira() {
  if (!Array.isArray(db.HistCarteira)) db.HistCarteira = [];
  const ativos = {};
  (db.Carteira || []).filter(a => ehSim(a['Ativa'])).forEach(a => { ativos[a['Ativo']] = { saldo: Number(a['Saldo atual']) || 0, aplicado: Number(a['Valor aplicado']) || 0 }; });
  const total = arred2(Object.values(ativos).reduce((s, x) => s + x.saldo, 0)), aplicado = arred2(Object.values(ativos).reduce((s, x) => s + x.aplicado, 0));
  const f = { mes: MES, total, aplicado, ativos };
  const i = db.HistCarteira.findIndex(h => h.mes === MES);
  const antes = i >= 0 ? JSON.stringify(db.HistCarteira[i]) : '';
  if (i >= 0) db.HistCarteira[i] = f; else db.HistCarteira.push(f);
  db.HistCarteira.sort((a, b) => a.mes < b.mes ? -1 : 1);
  return antes !== JSON.stringify(f);
}
const migrarC = migrar;
migrar = function () { migrarC(); fotografarCarteira(); };

/** Plano aceito (carteira modelo escolhida no agente) ou o perfil automático. */
function planoInvest() {
  const p = db.cfg.plano_aceito;
  if (p && MODELOS[p.perfil]) return { perfil: p.perfil, pesos: MODELOS[p.perfil], aceito: true, em: p.em };
  const perfil = perfilPorPrazo(60);
  return { perfil, pesos: MODELOS[perfil], aceito: false };
}

/** Divide o aporte do mês: primeiro a reserva (pela regra do %), depois as classes mais abaixo do alvo do plano. */
function ondeAportar() {
  const aporte = Number(db.cfg.aporte_mensal) || 0;
  const metaRes = Number(db.cfg.meta_reserva) || 0, res = reservaAtual();
  const paraReserva = res >= metaRes ? 0 : Math.min(metaRes - res, aporte * (Number(db.cfg.pct_reserva) || 0) / 100);
  const livre = arred2(aporte - paraReserva);
  const plano = planoInvest(), cart = carteiraAtual(), C = classesInvest();
  const totalDepois = cart.total + livre;
  const deficit = {};
  Object.keys(plano.pesos).forEach(k => { deficit[k] = Math.max(0, totalDepois * plano.pesos[k] / 100 - (cart.porClasse[k] || 0)); });
  const somaD = Object.values(deficit).reduce((s, v) => s + v, 0);
  const itens = Object.keys(plano.pesos).map(k => ({ k, nome: C[k].nome, ex: C[k].ex, cor: C[k].cor, alvo: plano.pesos[k], atual: cart.total ? (cart.porClasse[k] || 0) / cart.total * 100 : 0,
    valor: arred2(somaD ? livre * deficit[k] / somaD : livre * plano.pesos[k] / 100) })).filter(x => x.valor >= 1).sort((a, b) => b.valor - a.valor);
  return { aporte, paraReserva: arred2(paraReserva), livre, plano, itens };
}

/** O que está dando certo, o que não está, por que esta carteira e como bater as metas. */
function analiseInvest() {
  const C = classesInvest(), cart = carteiraAtual(), metas = analisarMetas(), plano = planoInvest();
  const cdi = Number(db.cfg.cdi_aa) || 13, inflacao = (Number(db.cfg.ipca_aa) || 4.5);
  const certo = [], errado = [], porque = [], comoBater = [];
  cart.ativos.forEach(x => {
    const g = x.aplicado ? (x.saldo - x.aplicado) / x.aplicado : 0;
    if (x.aplicado && g < -0.02) errado.push(`${x.a['Ativo']} está ${Math.round(g * 100)}% abaixo do valor aplicado (${brl(x.saldo - x.aplicado)}).`);
    else if (x.taxa && x.taxa < inflacao + 1 && x.classe !== 'liquidez') errado.push(`${x.a['Ativo']} rende ~${String(arred2(x.taxa)).replace('.', ',')}% a.a., quase só a inflação.`);
    else if (x.taxa >= cdi) certo.push(`${x.a['Ativo']} rende ~${String(arred2(x.taxa)).replace('.', ',')}% a.a., acima do CDI (${String(cdi).replace('.', ',')}%).`);
    else if (x.aplicado && g > 0.03) certo.push(`${x.a['Ativo']} já ganhou ${brl(x.saldo - x.aplicado)} (+${Math.round(g * 100)}%).`);
  });
  metas.forEach(a => {
    if (a.status === 'no-ritmo' || a.status === 'atingida') certo.push(`Meta ${a.m['Meta']}: ${a.status === 'atingida' ? 'atingida' : 'no ritmo, chega em ' + a.chega + ' meses'}.`);
    if (a.status === 'atrasada') {
      errado.push(`Meta ${a.m['Meta']} está abaixo do ritmo: recebe ${brl(a.recebe)}/mês e precisa de ${brl(a.precisa)}.`);
      const dif = arred2(a.precisa - a.recebe);
      const novoPrazo = a.chega !== null ? somarMeses(MES, a.chega) : null;
      comoBater.push(`**${a.m['Meta']}**: aumente o aporte dela em ${brl(dif)}/mês${novoPrazo ? `, ou aceite chegar em ${rotuloMes(novoPrazo)} com o aporte de hoje` : ''}. Outra saída é mandar para ela o cashback e os rendimentos do mês.`);
    }
  });
  if (cart.total && cart.pesos[cart.maior] >= 50) errado.push(`${Math.round(cart.pesos[cart.maior])}% da carteira está em ${C[cart.maior].nome}: risco concentrado.`);
  if (cart.nota === 'Boa') certo.push('A carteira está bem diversificada entre classes.');
  const res = reservaAtual(), metaRes = Number(db.cfg.meta_reserva) || 0;
  if (metaRes && res >= metaRes) certo.push('A reserva de emergência está completa.');
  else if (metaRes) errado.push(`A reserva de emergência ainda tem ${brl(res)} de ${brl(metaRes)}.`);
  const prazoMedio = metas.length ? Math.round(metas.reduce((s, a) => s + (a.meses || 60), 0) / metas.length) : 60;
  const pc = perfilCarteira(plano.pesos);
  porque.push(`Seu perfil é ${(db.cfg.perfil || 'Moderado').toLowerCase()} e o prazo médio das metas é de ${prazoMedio} meses, por isso a carteira ${FEM[plano.perfil]}${plano.aceito ? ' que você aceitou' : ''}.`);
  porque.push(`Ela rende ~${String(pc.taxa).replace('.', ',')}% a.a. no cenário base, com oscilação de ~${String(pc.vol).replace('.', ',')}%: a renda fixa (pós e IPCA+) segura o risco e FII, ações e exterior dão o crescimento de longo prazo.`);
  const faltam = Object.keys(plano.pesos).filter(k => plano.pesos[k] >= 5 && !((cart.pesos[k] || 0) >= plano.pesos[k] * 0.5)).map(k => C[k].nome);
  if (faltam.length) porque.push('Faltam na sua carteira: ' + faltam.join(', ') + '. Os próximos aportes vão primeiro para elas, sem precisar vender nada.');
  const aporte = Number(db.cfg.aporte_mensal) || 0;
  const precisaTotal = arred2(metas.filter(a => a.precisa !== null && a.status !== 'atingida').reduce((s, a) => s + a.precisa, 0));
  if (precisaTotal > aporte + 1) comoBater.unshift(`Para cumprir todos os prazos você precisaria aportar ${brl(precisaTotal)}/mês no total (hoje: ${brl(aporte)}).`);
  if (!comoBater.length && metas.length) comoBater.push('Com o aporte de hoje, as metas fecham no prazo. Mantenha a constância e revise a cada 6 meses.');
  return { certo, errado, porque, comoBater };
}

// ------------------------------------------------------------ 6.6 simulação com os ativos que você sugerir
const ETFS = { BOVA11: 'acoes', SMAL11: 'acoes', DIVO11: 'acoes', BOVV11: 'acoes', IVVB11: 'intl', SPXI11: 'intl', NASD11: 'intl', ACWI11: 'intl', XINA11: 'intl', EURP11: 'intl', WRLD11: 'intl', GOLD11: 'intl',
  HASH11: 'cripto', QBTC11: 'cripto', BITH11: 'cripto', QETH11: 'cripto', IMAB11: 'ipca', B5P211: 'ipca', IB5M11: 'ipca', FIXA11: 'pre', IRFM11: 'pre', LFTS11: 'liquidez', XFIX11: 'fii' };
function classeDoTexto(nome) {
  const t = normalizarTexto(nome), up = String(nome).toUpperCase().replace(/\s+/g, '');
  if (ETFS[up]) return ETFS[up];
  if (/^[A-Z]{4}3[45]$/.test(up)) return 'intl';
  if (/^[A-Z]{4}11$/.test(up)) return 'fii';
  if (/^[A-Z]{4}([3-8])F?$/.test(up)) return 'acoes';
  if (/selic|liquidez|caixa|poupanca/.test(t)) return 'liquidez';
  if (/ipca|inflacao/.test(t)) return 'ipca';
  if (/prefix/.test(t)) return 'pre';
  if (/cdb|lci|lca|cri|cra|debenture/.test(t)) return 'credito';
  if (/bitcoin|btc|ether|cripto/.test(t)) return 'cripto';
  if (/fii|imobiliari/.test(t)) return 'fii';
  if (/s&p|sp500|nasdaq|exterior|internacional|bdr|dolar|etf global/.test(t)) return 'intl';
  if (/multimercado|previdencia|fundo/.test(t)) return 'multi';
  if (/acao|acoes|ibovespa|dividendo/.test(t)) return 'acoes';
  return null;
}
function lerAtivosDigitados(texto) {
  const r = [], vistos = new Set();
  const re = /([A-Za-zÀ-ú0-9&+.\- ]{2,40}?)\s*[:=]?\s*(\d{1,3}(?:[.,]\d+)?)\s*%/g;
  let m;
  while ((m = re.exec(texto))) {
    const nome = m[1].replace(/^(e|com|mais|,|;)\s+/i, '').trim(), peso = Number(m[2].replace(',', '.'));
    if (!nome || !(peso > 0) || vistos.has(nome.toUpperCase())) continue;
    vistos.add(nome.toUpperCase());
    r.push({ nome, peso, classe: classeDoTexto(nome) });
  }
  return r;
}
function simularCarteira(perfil, ativos) {
  const C = classesInvest(), modelo = MODELOS[perfil];
  const soma = ativos.filter(a => a.classe).reduce((s, a) => s + a.peso, 0);
  const pesos = {};
  ativos.filter(a => a.classe).forEach(a => { pesos[a.classe] = (pesos[a.classe] || 0) + a.peso; });
  const resto = Math.max(0, 100 - soma);
  const somaModelo = Object.values(modelo).reduce((s, v) => s + v, 0);
  Object.keys(modelo).forEach(k => { pesos[k] = (pesos[k] || 0) + resto * modelo[k] / somaModelo; });
  const pv = carteiraAtual().total, aporte = Number(db.cfg.aporte_mensal) || 0;
  const pcS = perfilCarteira(pesos), pcM = perfilCarteira(modelo);
  const avisos = [];
  ativos.forEach(a => { if (!a.classe) avisos.push(`Não reconheci "${a.nome}": escreva o código (ex.: ITSA4, IVVB11) ou o tipo (Tesouro IPCA, CDB).`); });
  ativos.filter(a => a.classe === 'acoes' && a.peso > 10).forEach(a => avisos.push(`${a.nome} com ${a.peso}% é muito para uma ação só (o ideal é até 5-10%).`));
  if ((pesos.cripto || 0) > 5) avisos.push(`Cripto com ${Math.round(pesos.cripto)}% passa do teto de 5%.`);
  if (soma > 100.5) avisos.push(`Os percentuais somam ${arred2(soma)}%, mais que 100%.`);
  const rv = (pesos.acoes || 0) + (pesos.intl || 0) + (pesos.cripto || 0) + (pesos.fii || 0), rvM = (modelo.acoes || 0) + (modelo.intl || 0) + (modelo.cripto || 0) + (modelo.fii || 0);
  if (rv > rvM + 15) avisos.push(`Renda variável em ${Math.round(rv)}%, bem acima dos ${rvM}% da carteira ${FEM[perfil]}: mais retorno esperado, mas quedas maiores no caminho.`);
  return { sim: true, perfil, ativos, pesos, resto: arred2(resto), pv, aporte, s: pcS, m: pcM,
    p12: projetar(pv, aporte, 12, pcS.taxa, pcS.vol), m12: projetar(pv, aporte, 12, pcM.taxa, pcM.vol), p60: projetar(pv, aporte, 60, pcS.taxa, pcS.vol), m60: projetar(pv, aporte, 60, pcM.taxa, pcM.vol), avisos };
}
function htmlSim(c) {
  const C = classesInvest();
  const ks = Object.keys(c.pesos).filter(k => c.pesos[k] > 0.4).sort((a, b) => c.pesos[b] - c.pesos[a]);
  return `<div class="opcoes-cart"><div class="op rec-op" style="grid-column:1/-1">
    <b>Sua versão da carteira ${FEM[c.perfil]}</b>
    <div class="aloc" style="margin:8px 0 6px">${ks.map(k => `<div style="width:${c.pesos[k]}%;background:${C[k].cor}" title="${esc(C[k].nome)} ${Math.round(c.pesos[k])}%"></div>`).join('')}</div>
    <div class="aloc-leg">${ks.map(k => `<span><span class="bolinha" style="background:${C[k].cor}"></span>${esc(C[k].nome)} <b>${Math.round(c.pesos[k])}%</b></span>`).join('')}</div>
    <table style="margin-top:8px"><tr><th>Ativo que você sugeriu</th><th>Classe</th><th class="r">%</th></tr>
      ${c.ativos.map(a => `<tr><td>${esc(a.nome)}</td><td>${a.classe ? esc(C[a.classe].nome) : '<span class="pill aviso">não reconhecido</span>'}</td><td class="r">${a.peso}%</td></tr>`).join('')}
      ${c.resto > 0 ? `<tr><td colspan="2" class="nota">Restante, como na carteira modelo</td><td class="r">${c.resto}%</td></tr>` : ''}</table>
    <table style="margin-top:8px"><tr><th></th><th class="r">Sua versão</th><th class="r">Carteira modelo</th></tr>
      <tr><td>Rendimento esperado</td><td class="r">${String(c.s.taxa).replace('.', ',')}% a.a.</td><td class="r">${String(c.m.taxa).replace('.', ',')}% a.a.</td></tr>
      <tr><td>Oscilação</td><td class="r">${String(c.s.vol).replace('.', ',')}%</td><td class="r">${String(c.m.vol).replace('.', ',')}%</td></tr>
      <tr><td>Em 12 meses</td><td class="r"><b>${brl(c.p12.base[12])}</b><div class="nota">${brl(c.p12.pess[12])} a ${brl(c.p12.otim[12])}</div></td><td class="r">${brl(c.m12.base[12])}</td></tr>
      <tr><td>Em 5 anos</td><td class="r"><b>${brl(c.p60.base[60])}</b><div class="nota">${brl(c.p60.pess[60])} a ${brl(c.p60.otim[60])}</div></td><td class="r">${brl(c.m60.base[60])}</td></tr></table>
    <div class="nota" style="margin-top:6px">Começando de ${brl(c.pv)} e aportando ${brl(c.aporte)}/mês. Premissas médias por classe, não do ativo específico.</div>
  </div></div>`;
}
const htmlOpcoesV0 = htmlOpcoes;
htmlOpcoes = function (card) {
  if (card && card.sim) return htmlSim(card);
  return htmlOpcoesV0(card) + `<div class="linha op-acoes"><span class="nota">Escolha uma carteira:</span>${PERFIS.map(p => `<button class="btn sec peq" data-iv="conversar" data-perfil="${p}">Conversar sobre a ${FEM[p]}</button>`).join('')}${PERFIS.map(p => `<button class="btn fantasma peq" data-iv="aceitar" data-perfil="${p}">Aceitar a ${FEM[p]}</button>`).join('')}</div>`;
};

const enviarChatV0 = enviarChat;
enviarChat = async function (texto) {
  const foco = db.cfg.carteira_foco;
  const ativos = foco ? lerAtivosDigitados(texto) : [];
  if (!foco || !ativos.length) return enviarChatV0(texto);
  if (chatOcupado || !texto.trim()) return;
  const card = simularCarteira(foco, ativos);
  const dif = arred2(card.p12.base[12] - card.m12.base[12]);
  const linhas = [`Montei a sua versão da carteira ${FEM[foco]} com ${ativos.map(a => a.nome + ' ' + a.peso + '%').join(', ')}${card.resto > 0 ? ' e o restante (' + card.resto + '%) como na carteira modelo' : ''}.`,
    `Em 12 meses ela chega a ${brl(card.p12.base[12])} no cenário base, ${dif >= 0 ? brl(dif) + ' a mais' : brl(-dif) + ' a menos'} que a modelo, com oscilação de ${String(card.s.vol).replace('.', ',')}% (modelo: ${String(card.m.vol).replace('.', ',')}%).`]
    .concat(card.avisos.length ? ['Pontos de atenção: ' + card.avisos.join(' ')] : ['A troca mantém a diversificação. Se gostar, aceite a carteira para o Assessor usar no "Onde investir o aporte".'])
    .concat(['_Estimativas por classe de ativo; não é recomendação individual._']);
  db.ChatInvest.push({ role: 'user', text: texto.trim(), em: diaChave(HOJE) });
  db.ChatInvest.push({ role: 'assistant', text: linhas.join('\n\n'), card, em: diaChave(HOJE) });
  db.ChatInvest = db.ChatInvest.slice(-60);
  guardar(); render(); rolarChat();
};

// graficoAportes: ver v03.js

function graficoHistorico(serie) {
  const w = 720, h = 200, mg = { e: 70, d: 14, t: 14, b: 26 };
  const vals = serie.flatMap(p => [p.saldo, p.aplicado]);
  const max = Math.max(...vals) * 1.04, min = Math.min(...vals) * 0.96;
  const n = serie.length - 1;
  const x = i => mg.e + (n ? i / n : 0.5) * (w - mg.e - mg.d), y = v => mg.t + (max - v) / ((max - min) || 1) * (h - mg.t - mg.b);
  const linha = k => serie.map((p, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(p[k]).toFixed(1)).join(' ');
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="Histórico do saldo">
    ${[max, (max + min) / 2, min].map(t => `<line x1="${mg.e}" x2="${w - mg.d}" y1="${y(t)}" y2="${y(t)}" stroke="var(--borda)"/><text x="${mg.e - 6}" y="${y(t) + 4}" text-anchor="end">R$ ${Math.round(t / 1000)} mil</text>`).join('')}
    ${serie.map((p, i) => `<text x="${x(i)}" y="${h - 8}" text-anchor="middle">${nomeMesCurto(p.mes)}</text>`).join('')}
    <path d="${linha('aplicado')}" fill="none" stroke="var(--barra2)" stroke-width="1.5" stroke-dasharray="4 4"/>
    <path d="${linha('saldo')}" fill="none" stroke="var(--ok)" stroke-width="2.5"/>
    ${serie.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.saldo)}" r="4" fill="var(--ok)"><title>${rotuloMes(p.mes)}: ${brl(p.saldo)}</title></circle>`).join('')}
  </svg><div class="linha nota" style="gap:14px"><span><span class="bolinha" style="background:var(--ok)"></span> saldo</span><span><span class="bolinha" style="background:var(--barra2)"></span> valor aplicado</span></div>`;
}

function htmlCrescimento() {
  const C = classesInvest(), cart = carteiraAtual();
  if (!cart.ativos.length) return '';
  const sel = invSel && cart.ativos.find(x => x.a['Ativo'] === invSel) ? invSel : '';
  const alvo = sel ? cart.ativos.filter(x => x.a['Ativo'] === sel) : cart.ativos;
  const saldo = arred2(alvo.reduce((s, x) => s + x.saldo, 0)), aplicado = arred2(alvo.reduce((s, x) => s + x.aplicado, 0));
  const taxa = sel ? alvo[0].taxa : cart.taxa, vol = sel ? alvo[0].vol : cart.vol;
  const aporte = sel ? 0 : Number(db.cfg.aporte_mensal) || 0;
  const serie = (db.HistCarteira || []).map(h => ({ mes: h.mes, saldo: sel ? (h.ativos[sel] || {}).saldo || 0 : h.total, aplicado: sel ? (h.ativos[sel] || {}).aplicado || 0 : h.aplicado })).filter(p => p.saldo > 0);
  const proj = projetar(saldo, aporte, horizonteProj, taxa, vol);
  const ganho = arred2(saldo - aplicado);
  return `<div class="card secao"><div class="linha" style="justify-content:space-between"><h2 style="margin:0">Crescimento ${sel ? 'de ' + esc(sel) : 'da carteira'}</h2>
      <div class="seg">${[[12, '12 meses'], [60, '5 anos'], [120, '10 anos']].map(([n, r]) => `<button type="button" data-hz="${n}" class="${n === horizonteProj ? 'ativo t-Transferência' : ''}">${r}</button>`).join('')}</div></div>
    <div class="subabas" style="margin:10px 0"><button data-iv="sel" data-ativo="" class="${sel ? '' : 'ativo'}">Carteira toda</button>${cart.ativos.map(x => `<button data-iv="sel" data-ativo="${esc(x.a['Ativo'])}" class="${sel === x.a['Ativo'] ? 'ativo' : ''}"><span class="bolinha" style="background:${C[x.classe].cor}"></span> ${esc(x.a['Ativo'])}</button>`).join('')}</div>
    <div class="totais-filtro"><span>Aplicado <b>${brl(aplicado)}</b></span><span>Hoje <b>${brl(saldo)}</b></span><span>Ganho <b class="${ganho < 0 ? 'neg' : 'pos'}">${brl(ganho)}${aplicado ? ' (' + (ganho >= 0 ? '+' : '') + Math.round(ganho / aplicado * 1000) / 10 + '%)' : ''}</b></span><span>Rende <b>~${String(arred2(taxa)).replace('.', ',')}% a.a.</b></span><span>Em ${horizonteProj >= 12 ? horizonteProj / 12 + ' ano(s)' : horizonteProj + ' meses'} <b>${brl(proj.base[horizonteProj])}</b></span></div>
    ${serie.length >= 2 ? `<h3 style="font-size:13px;margin:10px 0 0">Histórico</h3>${graficoHistorico(serie)}` : `<p class="nota">O histórico mês a mês começa a ser gravado agora (uma foto por mês sempre que você abre o app). Por enquanto, veja a projeção:</p>`}
    <h3 style="font-size:13px;margin:10px 0 0">Projeção${aporte ? ' com aporte de ' + brl(aporte) + '/mês' : ' sem novos aportes'}</h3>
    ${graficoProjecao(proj, 0)}
    <div class="tabela secao"><table>
      <tr><th>Ativo</th><th class="r">Aplicado</th><th class="r">Hoje</th><th class="r">Ganho</th><th class="r">% a.a.</th><th class="r">Peso</th></tr>
      ${cart.ativos.map(x => { const g = arred2(x.saldo - x.aplicado); return `<tr class="${x.a['Ativo'] === sel ? 'sel-linha' : ''}"><td><span class="bolinha" style="background:${C[x.classe].cor}"></span> ${esc(x.a['Ativo'])}<div class="nota">${esc(C[x.classe].nome)}</div></td><td class="r">${brl(x.aplicado)}</td><td class="r">${brl(x.saldo)}</td><td class="r ${g < 0 ? 'neg' : 'pos'}">${brl(g)}${x.aplicado ? ' (' + (g >= 0 ? '+' : '') + Math.round(g / x.aplicado * 1000) / 10 + '%)' : ''}</td><td class="r">${String(arred2(x.taxa)).replace('.', ',')}%</td><td class="r">${cart.total ? Math.round(x.saldo / cart.total * 100) : 0}%</td></tr>`; }).join('')}
    </table></div>
    <p class="nota">Atualize "Saldo atual" de cada investimento em Cadastro › Investimentos uma vez por mês para o histórico ficar certo.</p>
  </div>`;
}

function htmlTopoInvest() {
  const meta = Number(db.cfg.aporte_mensal) || 0;
  const feitoMes = arred2(db.Aporte_Reserva.filter(a => mesDe(a['Mês']) === MES).reduce((s, a) => s + Number(a['Aporte']), 0));
  const feitoAno = arred2(db.Aporte_Reserva.filter(a => mesDe(a['Mês']).slice(0, 4) === MES.slice(0, 4)).reduce((s, a) => s + Number(a['Aporte']), 0));
  const metaAno = meta * (HOJE.getMonth() + 1);
  const oa = ondeAportar(), an = analiseInvest(), C = classesInvest();
  const li = (arr, vazio) => arr.length ? `<ul>${arr.map(t => `<li>${md(t)}</li>`).join('')}</ul>` : `<p class="nota">${vazio}</p>`;
  return `<div class="dupla2 secao">
    <div class="card"><div class="linha" style="justify-content:space-between"><h2 style="margin:0">Meta de aporte x feito</h2><button class="btn sec peq" data-iv="registrar">Registrar aporte</button></div>
      <div class="totais-filtro"><span>${rotuloMes(MES)}: <b class="${meta && feitoMes >= meta ? 'pos' : 'neg'}">${brl(feitoMes)}</b> de ${brl(meta)}</span><span>No ano: <b>${brl(feitoAno)}</b> de ${brl(metaAno)} (${metaAno ? Math.round(feitoAno / metaAno * 100) : 0}%)</span></div>
      ${graficoAportes()}
      <p class="nota">Verde: bateu a meta. Amarelo: aportou menos. Cinza: não registrou. A meta mensal fica em Cadastro › Configurações (aporte mensal planejado).</p></div>
    <div class="card"><h2>Onde investir o aporte de ${rotuloMes(MES)}</h2>
      <p class="nota" style="margin-top:0">${oa.plano.aceito ? `Plano aceito: carteira ${FEM[oa.plano.perfil]} (em ${dataBR(oa.plano.em)}).` : `Nenhuma carteira aceita ainda: usando a ${FEM[oa.plano.perfil]} pelo seu perfil e prazo. Aceite uma no agente abaixo.`}</p>
      ${oa.aporte ? `${oa.paraReserva ? `<div class="oferta"><span class="loja"><span class="bolinha" style="background:#1a73e8"></span> Reserva de emergência <span class="nota">Tesouro Selic ou CDB com liquidez diária</span></span><b>${brl(oa.paraReserva)}</b></div>` : ''}
        ${oa.itens.map(i => `<div class="oferta"><span class="loja"><span class="bolinha" style="background:${i.cor}"></span> ${esc(i.nome)} <span class="nota">alvo ${i.alvo}% · hoje ${Math.round(i.atual)}% · ${esc(i.ex)}</span></span><b>${brl(i.valor)}</b></div>`).join('')}
        <p class="nota">Total ${brl(oa.aporte)}. O aporte vai primeiro para as classes mais abaixo do alvo, assim a carteira se ajusta sem vender nada.</p>` : '<p class="nota">Defina o aporte mensal planejado em Cadastro › Configurações.</p>'}
    </div>
  </div>
  ${htmlCrescimento()}
  <div class="card secao"><h2>Análise do Assessor</h2>
    <div class="baloes">
      <div class="balao"><h4><span class="bolinha" style="background:var(--ok)"></span>O que está dando certo</h4>${li(an.certo, 'Cadastre seus investimentos e metas.')}</div>
      <div class="balao"><h4><span class="bolinha" style="background:var(--erro)"></span>O que não está</h4>${li(an.errado, 'Nada preocupante agora.')}</div>
      <div class="balao"><h4><span class="bolinha" style="background:var(--primaria)"></span>Por que esta carteira</h4>${li(an.porque, '')}</div>
      <div class="balao"><h4><span class="bolinha" style="background:var(--roxo)"></span>Como bater as metas</h4>${li(an.comoBater, 'Cadastre uma meta com prazo.')}</div>
    </div></div>`;
}

function htmlChat() {
  const chat = db.ChatInvest || [];
  const ultimaIA = chat.length - 1;
  const foco = db.cfg.carteira_foco;
  return `<div class="card secao" id="card-chat">
    <div class="agente-topo"><div class="avatar" aria-hidden="true">I</div><div style="flex:1"><h2>Agente investidor</h2><div class="nota" id="ia-status">${iaDisponivel === null ? 'Conectando...' : iaDisponivel ? 'Conversa com o Claude ligada' : 'Modo offline: respostas calculadas aqui'}</div></div>
      ${chat.length ? (chatModoSel ? `<button class="btn peq" data-iv="apagar-sel" ${chatSel.size ? '' : 'disabled'}>Apagar ${chatSel.size || ''} selecionada(s)</button><button class="btn sec peq" data-iv="sel-cancelar">Cancelar</button>` : '<button class="btn sec peq" data-iv="sel-modo">Selecionar para apagar</button><button class="btn sec peq" data-ix="limpar-chat">Limpar tudo</button>') : ''}</div>
    ${foco ? `<div class="msg ok foco-chat"><span style="flex:1;min-width:200px">Analisando a <b>carteira ${FEM[foco]}</b>. Escreva os ativos que você quer com o %, por exemplo: <i>ITSA4 5%, IVVB11 15%, Tesouro IPCA 2035 20%</i>. Eu mostro a projeção comparada com a modelo.</span> <button class="btn sec peq" data-iv="sair-foco">Sair da análise</button></div>` : ''}
    <div class="chat" id="chat-msgs">
      ${chat.length ? '' : `<div class="bolha ia">Oi${db.cfg.nome ? ', ' + esc(db.cfg.nome) : ''}! Sou o agente investidor. Me pergunte sobre uma meta, sobre a sua carteira ou simule um objetivo novo (ex.: "quero juntar R$ 80 mil em 4 anos"). Sempre te mostro três carteiras diversificadas com a projeção de 12 meses.</div>`}
      ${chat.map((m, i) => `<div class="bolha-linha ${m.role === 'user' ? 'eu' : 'ia'} ${chatSel.has(i) ? 'marcada' : ''}">${chatModoSel ? `<label class="sel-msg"><input type="checkbox" data-selmsg="${i}" ${chatSel.has(i) ? 'checked' : ''} aria-label="Selecionar mensagem"></label>` : ''}<div class="bolha ${m.role === 'user' ? 'eu' : 'ia'} ${m.card ? 'larga' : ''}"><div ${i === ultimaIA && m.role === 'assistant' ? 'id="ultima-ia"' : ''}>${md(m.text)}</div>${m.card ? htmlOpcoes(m.card) : ''}</div></div>`).join('')}
    </div>
    <div class="sugestoes">${(foco ? ['ITSA4 5%, TAEE11 5%, IVVB11 15%', 'BOVA11 10%, HGLG11 10%, Tesouro IPCA 25%', 'Bitcoin 10%, IVVB11 20%'] : SUGESTOES().concat(['O que está dando certo e errado na minha carteira?'])).map(s => `<button type="button" data-ix="sugestao" data-txt="${esc(s)}">${esc(s)}</button>`).join('')}</div>
    <form id="form-chat" class="linha" autocomplete="off"><input id="chat-in" placeholder="${foco ? 'Ex.: ITSA4 5%, IVVB11 15%...' : 'Pergunte ao agente investidor...'}" style="flex:1;min-width:0" ${chatOcupado ? 'disabled' : ''}><button class="btn" type="submit" ${chatOcupado ? 'disabled' : ''}>Enviar</button></form>
  </div>`;
}

// pergunta "o que está dando certo e errado" responde com a análise
const responderLocalV0 = responderLocal;
responderLocal = function (texto) {
  if (/dando certo|dando errado|o que (esta|está) (funcionando|errado)|analis/.test(normalizarTexto(texto))) {
    const an = analiseInvest();
    const plano = planoInvest(), cart = carteiraAtual();
    return { texto: ['**Dando certo:** ' + (an.certo.join(' ') || 'ainda pouco histórico.'), '**Não está dando certo:** ' + (an.errado.join(' ') || 'nada preocupante.'), '**Por que recomendo esta carteira:** ' + an.porque.join(' '), '**Para bater as metas:** ' + an.comoBater.join(' '), '_Estimativas; não é recomendação individual._'].join('\n\n'),
      card: { titulo: 'Seguindo o plano com os aportes', pv: cart.total, aporte: Number(db.cfg.aporte_mensal) || 0, meses: 12, alvo: 0, recomendado: plano.perfil } };
  }
  return responderLocalV0(texto);
};

const telaInvestirV0 = telaInvestir;
telaInvestir = function () {
  let h = telaInvestirV0();
  const i = h.indexOf('<div class="dupla2 secao">');
  if (i >= 0) h = h.slice(0, i) + htmlTopoInvest() + h.slice(i);
  const j = h.indexOf('<div class="card secao" id="card-chat">');
  if (j >= 0) h = h.slice(0, j) + htmlChat();
  const p0 = h.indexOf('<div class="card"><div class="linha" style="justify-content:space-between"><h2 style="margin:0">Projeção da carteira</h2>'), p1 = h.indexOf('<div class="card"><h2>Alocação atual</h2>');
  if (p0 >= 0 && p1 > p0) h = h.slice(0, p0) + h.slice(p1).replace('<div class="card"><h2>Alocação atual</h2>', '<div class="card" style="grid-column:1/-1"><h2>Alocação atual</h2>');
  return h.replace('<p>Sua carteira, para onde ela vai em 12 meses e um agente para planejar as metas.</p>', '<p>Aporte do mês, crescimento de cada investimento, onde aportar e um agente para planejar as metas.</p>');
};

document.addEventListener('click', e => {
  if (abaAtual !== 'investir') return;
  const t = e.target.closest('button');
  if (!t || !t.dataset.iv) return;
  const a = t.dataset.iv;
  if (a === 'sel') { invSel = t.dataset.ativo; render(); }
  else if (a === 'registrar') { abaAtual = 'investimentos'; render(); window.scrollTo(0, 0); }
  else if (a === 'conversar') {
    db.cfg.carteira_foco = t.dataset.perfil;
    db.ChatInvest.push({ role: 'assistant', text: `Vamos olhar a **carteira ${FEM[t.dataset.perfil]}** juntos. Me diga quais ações, fundos ou títulos você gostaria de ter e com quanto (%), e eu mostro como fica a projeção comparada com a carteira modelo.`, em: diaChave(HOJE) });
    guardar(); render(); rolarChat(); const el = document.getElementById('chat-in'); if (el) el.focus();
  }
  else if (a === 'aceitar') {
    db.cfg.plano_aceito = { perfil: t.dataset.perfil, em: diaChave(HOJE) };
    db.ChatInvest.push({ role: 'assistant', text: `Combinado: a **carteira ${FEM[t.dataset.perfil]}** agora é o seu plano. O quadro "Onde investir o aporte" lá em cima passa a dividir cada aporte por ela.`, em: diaChave(HOJE) });
    guardar(); render(); rolarChat(); avisoRapido('Plano de investimento atualizado.');
  }
  else if (a === 'sair-foco') { delete db.cfg.carteira_foco; guardar(); render(); }
  else if (a === 'sel-modo') { chatModoSel = true; chatSel = new Set(); render(); }
  else if (a === 'sel-cancelar') { chatModoSel = false; chatSel = new Set(); render(); }
  else if (a === 'apagar-sel') {
    if (!chatSel.size || !confirmar('Apagar ' + chatSel.size + ' mensagem(ns) selecionada(s)?')) return;
    db.ChatInvest = db.ChatInvest.filter((m, i) => !chatSel.has(i));
    chatModoSel = false; chatSel = new Set(); guardar(); render();
  }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (abaAtual !== 'investir' || t.dataset.selmsg === undefined) return;
  const i = Number(t.dataset.selmsg);
  if (t.checked) chatSel.add(i); else chatSel.delete(i);
  const b = document.querySelector('[data-iv="apagar-sel"]');
  if (b) { b.disabled = !chatSel.size; b.textContent = 'Apagar ' + (chatSel.size || '') + ' selecionada(s)'; }
  t.closest('.bolha-linha').classList.toggle('marcada', t.checked);
});
/* ===== Versão 01, rodada 2 (03/12/2026): transferência de/para, saldo calculado, uma previsão só,
   juros no Painel, conselho de compra do Buyer dentro do limite e detalhes ao passar o mouse ===== */

// ------------------------------------------------------------ campos novos
FORMULARIOS.lancamento.campos.push({ nome: 'Destino', tipo: 'lista', fonte: 'contasECartoes', rotulo: 'Para onde vai (só em Transferência)' });
ABAS.Lancamentos.cabecalho = ABAS.Lancamentos.cabecalho.concat(['Destino']);
FORMULARIOS.fixos.campos.splice(FORMULARIOS.fixos.campos.length - 1, 0, { nome: 'Juros % a.m.', tipo: 'percentual', rotulo: 'Juros ao mês, se for dívida ou financiamento (%)' });
ABAS.Fixos.cabecalho = ABAS.Fixos.cabecalho.concat(['Juros % a.m.']);
FORMULARIOS.configuracoes.campos.push({ nome: 'juros_rotativo', rotulo: 'Juros do rotativo do cartão (% ao mês)', tipo: 'percentual' });
(function () { const c = FORMULARIOS.configuracoes.campos.find(x => x.nome === 'orcamento_compras'); if (c) c.rotulo = 'Limite por mês para parcelas e compras (R$, vazio = teto de parcelas)'; })();

// ------------------------------------------------------------ cache por render (as contas abaixo são chamadas muitas vezes)
let memoVer = 0;
const memoCache = {};
function memoChave() { return memoVer + '|' + db.Lancamentos.length + '|' + db.Compras_Futuras.length + '|' + db.Fixos.length; }
function memo(nome, fn) {
  return function () {
    const k = memoChave(), c = memoCache[nome];
    if (c && c.k === k) return c.r;
    const r = fn();
    memoCache[nome] = { k, r };
    return r;
  };
}
function invalidar() { memoVer++; }
const guardarR2 = guardar;
guardar = function () { invalidar(); return guardarR2.apply(this, arguments); };

const migrarR2 = migrar;
migrar = function () {
  migrarR2();
  if (!db.cfg.transf_desde) db.cfg.transf_desde = MES;
  if (db.cfg.juros_rotativo === undefined || db.cfg.juros_rotativo === '') db.cfg.juros_rotativo = 14;
  const hj = diaChave(HOJE);
  db.Contas.forEach(c => { if (!c['Atualizado em']) c['Atualizado em'] = hj; if (!c._ts) c._ts = agoraTs(); });
  db.Fixos.forEach(f => {
    if (f['Juros % a.m.'] !== undefined) return;
    f['Juros % a.m.'] = f['Descrição'] === 'Dívida: imposto atrasado' ? 1 : f['Descrição'] === 'Dívida: USP atrasada' ? 2 : '';
  });
  db.Lancamentos.forEach(l => {
    if (l['Tipo'] !== 'Transferência' || l['Destino'] !== undefined) return;
    const d = normalizarTexto(l['Descrição']);
    const k = /fatura|cartao/.test(d) ? db.Cartoes.find(c => d.indexOf(normalizarTexto(c['Cartão'])) >= 0) : null;
    l['Destino'] = k ? k['Cartão'] : '';
  });
  db.Compras_Futuras.forEach(c => { if (c['Plano'] && (c['Status'] || 'Planejada') !== 'Planejada') delete c['Plano']; });
};

// ------------------------------------------------------------ 1 TRANSFERÊNCIAS, SALDO DAS CONTAS E FATURAS PAGAS
function dataK(v) { const d = parseData(v); return d ? diaChave(d) : ''; }
function contaPorNome(n) { return db.Contas.find(c => c['Conta'] === n); }

/** Movimentos de uma conta depois do dia em que você informou o saldo (até hoje). */
function movimentosConta(nome) {
  const c = contaPorNome(nome);
  if (!c) return [];
  const desde = dataK(c['Atualizado em']), hj = diaChave(HOJE), r = [], ts = Number(c._ts) || 0;
  db.Lancamentos.forEach(l => {
    const d = dataK(l['Data']);
    if (!d || d < desde || d > hj || (d === desde && !(Number(l._ts) > ts))) return;
    const v = Number(l['Valor']) || 0;
    if (l['Conta/Cartão'] === nome) r.push({ l, v: l['Tipo'] === 'Entrada' ? v : -v });
    else if (l['Tipo'] === 'Transferência' && l['Destino'] === nome) r.push({ l, v });
  });
  return r;
}
let tsSeq = 0;
function agoraTs() { tsSeq = (tsSeq + 1) % 1000; return Date.now() * 1000 + tsSeq; }
// cada lançamento novo guarda a hora em que foi criado (para saber se veio antes ou depois do saldo informado no mesmo dia)
const lancarR2 = lancar;
lancar = function (d, valores, id, origem) { const antes = d.Lancamentos.length; lancarR2(d, valores, id, origem); const t = agoraTs(); d.Lancamentos.slice(antes).forEach(l => { l._ts = t; }); };
function saldoConta(nome) {
  const c = contaPorNome(nome);
  return c ? arred2((Number(c['Saldo atual']) || 0) + movimentosConta(nome).reduce((s, x) => s + x.v, 0)) : 0;
}
function contasCaixa() { return db.Contas.filter(c => ehSim(c['Ativa']) && c['Tipo'] !== 'Investimento'); }
saldoContas = function () { return arred2(contasCaixa().reduce((s, c) => s + saldoConta(c['Conta']), 0)); };

function dataVenc(k, m) { const p = m.split('-').map(Number); return new Date(p[0], p[1] - 1, Math.min(Number(k['Dia vencimento']) || 1, diasNoMes(p[0], p[1]))); }

/**
 * Faturas de um cartão a partir do mês em que a versão com transferências começou.
 * Cada pagamento (Transferência com destino no cartão) quita a fatura mais antiga que ainda tem saldo.
 */
const faturasMemo = {};
function faturasCartao(nome) {
  const k0 = memoChave();
  if (faturasMemo[nome] && faturasMemo[nome].k === k0) return faturasMemo[nome].r;
  const k = db.Cartoes.find(c => c['Cartão'] === nome) || {};
  const desde = db.cfg.transf_desde || MES;
  const meses = {};
  db.Lancamentos.forEach(l => {
    if (l['Conta/Cartão'] !== nome || l['Tipo'] !== 'Saída') return;
    const m = mesDe(l['Mês fatura']);
    if (!m || m < desde) return;
    const x = meses[m] = meses[m] || { total: 0, parcelas: 0, pago: 0, linhas: [] };
    x.total += Number(l['Valor']) || 0;
    if (l['Parcela']) x.parcelas += Number(l['Valor']) || 0;
    x.linhas.push(l);
  });
  const ordem = Object.keys(meses).sort();
  const pags = db.Lancamentos.filter(l => l['Tipo'] === 'Transferência' && l['Destino'] === nome && dataK(l['Data']) >= desde + '-01' && dataK(l['Data']) <= diaChave(HOJE)).sort((a, b) => dataK(a['Data']) < dataK(b['Data']) ? -1 : 1);
  let credito = 0;
  pags.forEach(p => {
    let v = Number(p['Valor']) || 0;
    for (const m of ordem) {
      const x = meses[m], falta = x.total - x.pago;
      if (falta <= 0.004) continue;
      const u = Math.min(falta, v); x.pago += u; v -= u;
      if (v <= 0.004) break;
    }
    credito += Math.max(0, v);
  });
  const hj = hoje0();
  ordem.forEach(m => {
    const x = meses[m];
    x.total = arred2(x.total); x.parcelas = arred2(x.parcelas); x.pago = arred2(x.pago);
    x.aberto = arred2(Math.max(0, x.total - x.pago));
    x.venc = dataVenc(k, m); x.paga = x.total > 0 && x.aberto <= 0.009; x.vencida = x.aberto > 0.009 && x.venc < hj;
  });
  const r = { meses, credito: arred2(credito), pagamentos: pags };
  faturasMemo[nome] = { k: k0, r };
  return r;
}

const faturaCartaoR2 = faturaCartao;
faturaCartao = function (nome, mes) {
  const r = faturaCartaoR2(nome, mes);
  const x = faturasCartao(nome).meses[mes];
  r.pago = x ? x.pago : (mes < (db.cfg.transf_desde || MES) ? r.total : 0);
  r.aberto = arred2(Math.max(0, r.total - r.pago));
  r.paga = r.total > 0 && r.aberto <= 0.009;
  return r;
};

/** A fatura que você deve pagar primeiro: a mais antiga em aberto (até o mês que vem). */
function faturaAPagar(nome) {
  const k = db.Cartoes.find(c => c['Cartão'] === nome);
  if (!k) return null;
  const fs = faturasCartao(nome).meses, lim = somarMeses(MES, 1);
  const m = Object.keys(fs).sort().find(x => x <= lim && fs[x].aberto > 0.009);
  return m ? { m, aberto: fs[m].aberto, total: fs[m].total, venc: fs[m].venc, vencida: fs[m].vencida } : null;
}

const vencimentoProximoR2 = vencimentoProximo;
vencimentoProximo = function (k) {
  const v = vencimentoProximoR2(k);
  if (!v) return v;
  const f = faturaCartao(k['Cartão'], v.mes);
  return Object.assign(v, { total: f.total, valor: f.aberto, paga: f.paga, pago: f.pago });
};

// formulário rápido: De (conta) e Para (conta ou cartão)
const formRapidoR2 = formRapido;
formRapido = function () {
  const r = rapido;
  let h = formRapidoR2();
  if (r.tipo !== 'Transferência') return h;
  const op = opcoes();
  const destinos = op.contasECartoes.filter(x => x !== r.conta);
  const selD = `<div><label>Para (conta ou cartão) *</label><select id="rap-dest"><option value="">—</option>${destinos.map(o => `<option value="${esc(o)}" ${o === r.dest ? 'selected' : ''}>${esc(o)}${op.cartoes.indexOf(o) >= 0 ? ' · pagar fatura' : ''}</option>`).join('')}</select></div>`;
  h = h.replace(/<div><label>Conta \*<\/label>(<select id="rap-conta">[\s\S]*?<\/select>)<\/div>/, (x, s) => `<div><label>De (conta) *</label>${s}</div>${selD}`);
  let nota = 'Transferência não é gasto: ela só tira de uma conta e põe em outra. Para um cartão, ela paga a fatura.';
  if (r.dest && op.cartoes.indexOf(r.dest) >= 0) {
    const f = faturaAPagar(r.dest);
    nota = f ? `Fatura do ${r.dest} de ${rotuloMes(f.m)}: falta pagar <b>${brl(f.aberto)}</b> (${f.vencida ? '<span class="neg">venceu em ' + dm(f.venc) + '</span>' : 'vence ' + dm(f.venc)}). Ao lançar, a fatura baixa, o saldo de ${esc(r.conta || 'sua conta')} diminui e o valor sai da previsão. <button type="button" class="btn sec peq" data-rfat="${esc(r.dest)}">Usar ${brl(f.aberto)}</button>`
      : `O ${esc(r.dest)} não tem fatura em aberto agora. Se pagar mesmo assim, o valor fica como crédito para a próxima fatura.`;
  } else if (r.dest) nota = `Move o dinheiro de ${esc(r.conta || 'uma conta')} para ${esc(r.dest)}: o saldo de uma desce e o da outra sobe. Não conta como gasto.`;
  return h.replace('Use Transferência para pagamento de fatura e para mover dinheiro entre contas. Não conta como gasto.', nota);
};
const lerRapidoR2 = lerRapido;
lerRapido = function () { lerRapidoR2(); const d = document.getElementById('rap-dest'); if (d) rapido.dest = d.value; };
const salvarRapidoR2 = salvarRapido;
salvarRapido = function () {
  if (rapido.tipo !== 'Transferência') return salvarRapidoR2();
  const dest = rapido.dest || '', de = rapido.conta;
  if (!dest) { rapidoMsg = { ok: false, texto: ['Escolha para onde vai o dinheiro (uma conta ou um cartão).'] }; return false; }
  if (dest === de) { rapidoMsg = { ok: false, texto: ['A conta de origem e a de destino são a mesma.'] }; return false; }
  const antes = db.Lancamentos.length;
  const ok = salvarRapidoR2();
  if (!ok) return ok;
  db.Lancamentos.slice(antes).forEach(l => { l['Destino'] = dest; });
  invalidar();
  const v = Number(db.Lancamentos[antes] && db.Lancamentos[antes]['Valor']) || 0;
  const textos = [];
  if (ehCartao(dest)) {
    const f = faturaAPagar(dest);
    textos.push('Pagamento de ' + brl(v) + ' na fatura do ' + dest + '. ' + (f ? 'Ainda falta ' + brl(f.aberto) + ' da fatura de ' + rotuloMes(f.m) + '.' : 'Fatura quitada: ela saiu da previsão.'));
  } else textos.push(brl(v) + ' foram de ' + de + ' para ' + dest + '.');
  textos.push('Saldo de ' + de + ': ' + brl(saldoConta(de)) + (contaPorNome(dest) ? ' · ' + dest + ': ' + brl(saldoConta(dest)) : '') + '.');
  rapidoMsg = { ok: true, texto: textos };
  rapido.dest = '';
  guardar();
  return ok;
};
// formulário completo (Cadastro > Lançamentos > formulário ou planilha)
const salvarLancamentoR2 = salvarLancamento;
salvarLancamento = function (v) {
  if (v['Tipo'] === 'Transferência' && v['Destino'] && v['Destino'] === v['Conta/Cartão']) return { ok: false, erros: ['A conta de origem e a de destino são a mesma.'] };
  if (v['Tipo'] === 'Transferência' && v['Destino'] && ehCartao(v['Conta/Cartão'])) return { ok: false, erros: ['A transferência sai de uma conta. Para pagar a fatura, escolha a conta em "Conta ou cartão" e o cartão em "Para onde vai".'] };
  const antes = db.Lancamentos.length;
  const r = salvarLancamentoR2(v);
  if (r.ok) db.Lancamentos.slice(antes).forEach(l => { l['Destino'] = v['Tipo'] === 'Transferência' ? (v['Destino'] || '') : ''; });
  return r;
};
// saldo informado: guarda a data para somar só o que vier depois
const salvarUpsertR2 = salvarUpsert;
salvarUpsert = function (def, valores, original) {
  if (def.aba === 'Contas') {
    const ant = original ? db.Contas.find(c => normalizarTexto(c['Conta']) === normalizarTexto(original)) : null;
    if (!ant || Number(ant['Saldo atual']) !== Number(valores['Saldo atual'])) { valores['Atualizado em'] = diaChave(HOJE); valores._ts = agoraTs(); }
  }
  return salvarUpsertR2(def, valores, original);
};
const editarLinhaR2 = editarLinha;
editarLinha = function (p, idx, dados) {
  const reg = p.aba === 'Contas' ? db.Contas[idx] : null, antes = reg ? Number(reg['Saldo atual']) : null;
  const r = editarLinhaR2(p, idx, dados);
  if (reg && r && r.ok && Number(reg['Saldo atual']) !== antes) { reg['Atualizado em'] = diaChave(HOJE); reg._ts = agoraTs(); }
  return r;
};

/** Monta o formulário rápido para pagar uma fatura e leva você para o Cadastro. */
function prepararPagamento(cartao) {
  const f = faturaAPagar(cartao);
  const conta = (contasCaixa().filter(c => c['Tipo'] === 'Corrente').sort((a, b) => saldoConta(b['Conta']) - saldoConta(a['Conta']))[0] || contasCaixa()[0] || {})['Conta'] || '';
  Object.assign(rapido, { tipo: 'Transferência', data: diaChave(HOJE), desc: 'Pagamento fatura ' + cartao + (f ? ' ' + rotuloMes(f.m) : ''), valor: f ? String(f.aberto).replace('.', ',') : '', conta, dest: cartao, cat: '', sub: '', parcelas: 1, recorrente: false });
  planAtual = 'Lancamentos';
  foco = 'rap-valor';
  irPara('cadastro');
}

// ------------------------------------------------------------ 2 UMA PREVISÃO SÓ PARA O SISTEMA TODO
/** Média dos gastos variáveis (sem fixos e sem parcelas) dos 3 últimos meses com lançamentos. */
function mediaVar(filtro) {
  let s = 0, n = 0;
  for (let i = 1; i <= 3; i++) {
    const m = somarMeses(MES, -i);
    if (!db.Lancamentos.some(l => mesDe(l['Data']) === m)) continue;
    s += somaV(lancMes(m, 'Saída').filter(l => l['Origem'] !== 'Fixo' && !l['Parcela'] && filtro(l))); n++;
  }
  return n ? arred2(s / n) : 0;
}

/** Média de variáveis por categoria (3 últimos meses com lançamentos). */
function mediaVarCat(filtro) {
  const r = {}; let n = 0;
  for (let i = 1; i <= 3; i++) {
    const m = somarMeses(MES, -i);
    if (!db.Lancamentos.some(l => mesDe(l['Data']) === m)) continue;
    n++;
    lancMes(m, 'Saída').filter(l => l['Origem'] !== 'Fixo' && !l['Parcela'] && filtro(l)).forEach(l => { const k = l['Categoria'] || '(sem categoria)'; r[k] = (r[k] || 0) + (Number(l['Valor']) || 0); });
  }
  Object.keys(r).forEach(k => { r[k] = n ? r[k] / n : 0; });
  return r;
}
/** Planos de compra que você aceitou no Buyer (itens ainda não comprados). */
function planosAceitos() {
  return db.Compras_Futuras.map((it, idx) => ({ it, idx, pl: it['Plano'] })).filter(x => x.pl && x.pl.f && (x.it['Status'] || 'Planejada') === 'Planejada');
}
function pagamentosDoPlano(pl) { const r = []; for (let k = 0; k < (Number(pl.n) || 1); k++) r.push({ m: somarMeses(pl.f, k), v: arred2(pl.parcela), k: k + 1 }); return r; }

/**
 * Previsão de caixa de um mês (do mês atual em diante): o que ainda vai entrar e sair.
 * Mês atual: só o que falta (fixos que ainda não caíram, faturas em aberto, o que resta da média de variáveis).
 * opt.filtro (lançamentos e fixos), opt.filtroCompra (itens do Buyer), opt.sugestoes (plano do Buyer não aceito).
 */
function prevMes(m, opt) {
  opt = opt || {};
  const ok = opt.filtro || (() => true), okC = opt.filtroCompra || (() => true), filtrado = !!opt.ativo;
  const atual = m === MES, hj = diaChave(HOJE);
  const det = { entradas: [], contas: [], faturas: [], variaveis: [], compras: [], sugestoes: [], aporte: [] };
  let entradas = 0, contas = 0, faturas = 0, parcelas = 0, juros = 0, investido = 0;
  const jaLancado = f => db.Lancamentos.some(l => l['Tipo'] === f['Tipo'] && mesDe(l['Data']) === m && normalizarTexto(l['Descrição']) === normalizarTexto(f['Descrição']));
  fixosDoMes(m).forEach(x => {
    if (x.lancado || !ok(x.f) || jaLancado(x.f)) return;
    const v = x.valor, nome = x.f['Descrição'] + ' (dia ' + x.dia + ')';
    if (x.f['Tipo'] === 'Entrada') { if (!ehCartao(x.f['Conta/Cartão'])) { entradas += v; det.entradas.push([nome, v]); } }
    else if (ehCartao(x.f['Conta/Cartão'])) { faturas += v; det.faturas.push([x.f['Descrição'] + ' (fixo no ' + x.f['Conta/Cartão'] + ')', v]); }
    else { contas += v; det.contas.push([nome, v]); if (Number(x.f['Juros % a.m.']) > 0) juros += v; }
  });
  db.Lancamentos.forEach(l => {
    const d = dataK(l['Data']);
    if (d <= hj || mesDe(d) !== m || ehCartao(l['Conta/Cartão']) || !ok(l)) return;
    const v = Number(l['Valor']) || 0;
    if (l['Tipo'] === 'Entrada') { entradas += v; det.entradas.push([l['Descrição'] + ' (' + dm(parseData(d)) + ', lançado)', v]); }
    else if (l['Tipo'] === 'Saída') { contas += v; det.contas.push([l['Descrição'] + ' (' + dm(parseData(d)) + ', lançado)', v]); }
    else if (l['Tipo'] === 'Transferência' && !filtrado) {
      const de = contaPorNome(l['Conta/Cartão']), para = contaPorNome(l['Destino']);
      const caixa = c => c && ehSim(c['Ativa']) && c['Tipo'] !== 'Investimento';
      if (caixa(de) && para && para['Tipo'] === 'Investimento') { investido += v; det.aporte.push([l['Descrição'] + ' → ' + l['Destino'] + ' (' + dm(parseData(d)) + ')', v]); }
    }
  });
  db.Cartoes.forEach(k => {
    const nome = k['Cartão'];
    if (filtrado) {
      const ls = db.Lancamentos.filter(l => l['Conta/Cartão'] === nome && l['Tipo'] === 'Saída' && mesDe(l['Mês fatura']) === m && ok(l));
      const v = somaV(ls);
      if (v) { faturas += v; parcelas += somaV(ls.filter(l => l['Parcela'])); det.faturas.push(['Fatura ' + nome + ' (parte do filtro)', v]); }
      return;
    }
    const fs = faturasCartao(nome).meses;
    Object.keys(fs).forEach(fm => {
      const x = fs[fm];
      if (x.aberto <= 0.009) return;
      if (fm === m || (atual && fm < m)) {
        faturas += x.aberto; parcelas += Math.min(x.parcelas, x.aberto);
        det.faturas.push(['Fatura ' + nome + (fm < m ? ' de ' + rotuloMes(fm) + ' (vencida)' : '') + (x.pago ? ' · já pagou ' + brl(x.pago) : ''), x.aberto]);
      }
    });
  });
  const media = mediaVar(ok);
  // gastos variáveis já lançados no mês (inclusive com data futura): por categoria, o que passar da média soma por fora
  const varLs = lancMes(m, 'Saída').filter(l => l['Origem'] !== 'Fixo' && !l['Parcela'] && ok(l));
  const real = somaV(varLs.filter(l => dataK(l['Data']) <= hj)), futuro = somaV(varLs.filter(l => dataK(l['Data']) > hj));
  const medCat = mediaVarCat(ok), lancCat = agrupar(varLs, 'Categoria');
  const variaveis = arred2(Object.keys(medCat).reduce((t, k) => t + Math.max(0, medCat[k] - (lancCat[k] || 0)), 0));
  det.variaveis.push(['Média dos 3 últimos meses', media]);
  if (real) det.variaveis.push(['Já gasto neste mês', real]);
  if (futuro) det.variaveis.push(['Já lançado com data futura (entra em contas ou faturas)', futuro]);
  let compras = 0;
  planosAceitos().forEach(({ it, pl }) => {
    if (!okC(it, pl)) return;
    pagamentosDoPlano(pl).forEach(p => { if (p.m === m) { compras += p.v; det.compras.push([it['Item'] + (pl.n > 1 ? ' ' + p.k + '/' + pl.n : '') + ' · ' + pl.forma, p.v]); } });
  });
  let sugestoes = 0;
  (opt.sugestoes || []).forEach(p => {
    if (p.aceito || !okC(p.r.item, p)) return;
    for (let k = 0; k < p.n; k++) if (somarMeses(p.f, k) === m) { sugestoes += p.parcela; det.sugestoes.push([p.r.item['Item'] + (p.n > 1 ? ' ' + (k + 1) + '/' + p.n : '') + ' · ' + p.op.forma, p.parcela]); }
  });
  const planejado = atual && db.Aporte_Reserva.some(a => mesDe(a['Mês']) === MES) ? 0 : Number(db.cfg.aporte_mensal) || 0;
  if (planejado) det.aporte.unshift(['Aporte mensal planejado', planejado]);
  const aporte = opt.semAporte || filtrado ? 0 : Math.max(planejado, investido);
  const r = { mes: m, entradas, contas, faturas, parcelas, variaveis, compras, sugestoes, aporte, juros, investido };
  Object.keys(r).forEach(k => { if (typeof r[k] === 'number') r[k] = arred2(r[k]); });
  r.total = arred2(r.contas + r.faturas + r.variaveis + r.compras);
  r.sobra = arred2(r.entradas - r.total);
  r.det = det;
  return r;
}

/** Projeção de caixa: saldo calculado das contas hoje + a previsão de cada mês. */
function projecaoUnificada(n, opt) {
  let saldo = saldoContas(), comSug = saldo;
  return proximosMeses(MES, n || 12).map(m => {
    const p = prevMes(m, opt);
    const ini = saldo;
    saldo = arred2(saldo + p.entradas - p.total - p.aporte);
    comSug = arred2(comSug + p.entradas - p.total - p.aporte - p.sugestoes);
    return Object.assign(p, { saldoInicial: ini, saidasFixas: p.contas, saldoFinal: saldo, saldoComSugestoes: comSug });
  });
}

const calcularR2 = calcular;
calcular = memo('calcular', function () {
  const c = calcularR2();
  c.saldoInicial = saldoContas();
  let sug = [];
  try { sug = (planoBuyer().sug || {}).plano || []; } catch (e) { sug = []; }
  c.projecao = projecaoUnificada(12, { sugestoes: sug });
  return c;
});
// a recomendação do Buyer usa calcular() só pelas parcelas; evita a volta (calcular -> planoBuyer -> calcular)
let dentroDoBuyer = false;
const calcularCompleto = calcular;
calcular = function () {
  if (dentroDoBuyer) { const c = calcularR2(); c.saldoInicial = saldoContas(); return c; }
  return calcularCompleto();
};

function linhasTip(titulo, lista, total) {
  const ls = (lista || []).filter(x => Math.abs(x[1]) >= 0.01);
  return titulo + (total !== undefined ? ': ' + brl(total) : '') + '\n' + (ls.length ? ls.slice(0, 12).map(x => '• ' + x[0] + ': ' + brl(x[1])).join('\n') + (ls.length > 12 ? '\n… e mais ' + (ls.length - 12) : '') : 'nada previsto');
}

telaProjecao = function (c) {
  const pj = c.projecao;
  const temSug = pj.some(p => p.sugestoes > 0);
  const cel = (p, campo, titulo) => `<td class="r" data-tip="${esc(linhasTip(titulo + ' em ' + rotuloMes(p.mes), p.det[campo], p[campo]))}">${p[campo] ? brl(p[campo]) : '—'}</td>`;
  return `<div class="card"><h2>Saldo final projetado</h2>${grafico(pj)}</div>
  <div class="card secao"><h2>Mês a mês</h2><div class="tabela"><table>
    <tr><th>Mês</th><th class="r">Saldo inicial</th><th class="r">Entradas</th><th class="r">Contas e fixos</th><th class="r">Faturas de cartão</th><th class="r">Variáveis</th><th class="r">Compras aceitas</th><th class="r">Aporte</th><th class="r">Saldo final</th>${temSug ? '<th class="r">Com as sugestões do Buyer</th>' : ''}<th>Situação</th></tr>
    ${pj.map((r, i) => `<tr><td><b>${rotuloMes(r.mes)}</b>${i === 0 ? ' <span class="nota">(o que falta)</span>' : ''}</td><td class="r">${brl(r.saldoInicial)}</td>${cel(r, 'entradas', 'Entradas')}${cel(r, 'contas', 'Contas e fixos')}<td class="r" data-tip="${esc(linhasTip('Faturas em ' + rotuloMes(r.mes), r.det.faturas, r.faturas) + (r.parcelas ? '\n' + brl(r.parcelas) + ' são parcelas' : ''))}">${r.faturas ? brl(r.faturas) : '—'}</td>${cel(r, 'variaveis', 'Variáveis')}${cel(r, 'compras', 'Compras aceitas no Buyer')}${cel(r, 'aporte', 'Aporte')}<td class="r"><b class="${r.saldoFinal < 0 ? 'neg' : ''}">${brl(r.saldoFinal)}</b></td>${temSug ? `<td class="r" data-tip="${esc(linhasTip('Sugestões do Buyer em ' + rotuloMes(r.mes), r.det.sugestoes, r.sugestoes))}"><span class="${r.saldoComSugestoes < 0 ? 'neg' : ''}">${brl(r.saldoComSugestoes)}</span></td>` : ''}<td><span class="pill ${r.saldoFinal < 0 ? 'erro' : 'ok'}">${r.saldoFinal < 0 ? 'Negativo' : 'OK'}</span></td></tr>`).join('')}
  </table></div>
  <p class="nota">Começa no saldo calculado das suas contas hoje (${brl(c.saldoInicial)}): o saldo que você informou mais as entradas, menos as saídas e as transferências lançadas depois. Faturas já descontam o que você pagou. Variáveis = média dos 3 últimos meses sem fixos e sem parcelas. É a mesma conta do Painel, do Buyer e dos avisos. Passe o mouse nos valores para ver o que compõe cada um.</p></div>`;
};

// Painel: a previsão do Painel passa a ser esta (com os filtros do Painel)
function filtroPainel() {
  const ativo = !!(pf.centro || pf.conta || pf.cat);
  return {
    ativo,
    filtro: x => passaFiltro(x) && (!pf.cat || x['Categoria'] === pf.cat),
    filtroCompra: (it, pl) => (!pf.cat || it['Categoria'] === pf.cat) && (!pf.centro || (it['Centro de custo'] || '') === pf.centro) && (!pf.conta || (pl && (pl.forma === pf.conta || (pl.op && pl.op.forma === pf.conta))))
  };
}
var comprasPrevistasPorMes = function () { return {}; };
var previsaoMes = function (mes) {
  const p = prevMes(mes, Object.assign(filtroPainel(), { sugestoes: (planoBuyer().sug || {}).plano || [] }));
  return Object.assign(p, { entFix: p.entradas, saiFix: p.contas, itensCompra: p.det.compras.map(x => x[0]), totalCom: p.total });
};

const telaPainelR2 = telaPainel;
telaPainel = function (c) {
  let h = telaPainelR2(c);
  const op = filtroPainel();
  const sug = (planoBuyer().sug || {}).plano || [];
  const prev = proximosMeses(MES, 7).map(m => prevMes(m, Object.assign({}, op, { sugestoes: sug })));
  const proj = op.ativo ? null : c.projecao;
  const prox = prev[1];
  // KPI do mês que vem
  const iK = h.indexOf('<div class="kpi destaque"><div class="rot">Previsão de ');
  const fK = iK >= 0 ? h.indexOf('<div class="dupla2 secao">', iK) : -1;
  if (iK >= 0 && fK > iK) {
    const fim = h.lastIndexOf('</div>', h.lastIndexOf('</div>', fK) - 1);
    h = h.slice(0, iK) + `<div class="kpi destaque" data-tip="${esc(['Previsão de ' + rotuloMes(prox.mes), '• Contas e fixos: ' + brl(prox.contas), '• Faturas de cartão: ' + brl(prox.faturas) + ' (' + brl(prox.parcelas) + ' em parcelas)', '• Variáveis (média): ' + brl(prox.variaveis), '• Compras aceitas no Buyer: ' + brl(prox.compras), 'Entradas previstas: ' + brl(prox.entradas)].join('\n'))}"><div class="rot">Previsão de ${rotuloMes(prox.mes)}</div><div class="val">${brl(prox.total)}</div><div class="det">${brl(prox.faturas)} em faturas · ${brl(prox.contas)} em contas · ${brl(prox.variaveis)} variáveis${prox.compras ? ' · ' + brl(prox.compras) + ' em compras' : ''}</div></div>` + h.slice(fim + 6);
  }
  // card de previsão
  const iP = h.indexOf('<div class="card secao"><div class="linha" style="justify-content:space-between"><h2 style="margin:0">Previsão de custos e parcelas</h2>');
  const fP = iP >= 0 ? h.indexOf('<div class="grade secao">', iP) : -1;
  if (iP >= 0 && fP > iP) {
    const temSug = prev.some(p => p.sugestoes > 0);
    const td = (p, campo, titulo, extra) => `<td class="r" data-tip="${esc(linhasTip(titulo + ' em ' + rotuloMes(p.mes), p.det[campo], p[campo]) + (extra || ''))}">${p[campo] ? brl(p[campo]) : '—'}</td>`;
    const card = `<div class="card secao"><div class="linha" style="justify-content:space-between"><h2 style="margin:0">Previsão de custos e parcelas</h2><span class="nota">${op.ativo ? 'com os filtros do Painel' : 'a mesma da Projeção de caixa e do Buyer'}</span></div>
    <div class="tabela"><table>
      <tr><th>Mês</th><th class="r">Entradas previstas</th><th class="r">Contas e fixos</th><th class="r">Faturas de cartão</th><th class="r">Variáveis</th><th class="r">Compras aceitas</th><th class="r">Total previsto</th><th class="r">Sobra do mês</th>${proj ? '<th class="r">Saldo no fim</th>' : ''}${temSug ? '<th class="r">Sugestões do Buyer</th>' : ''}</tr>
      ${prev.map((p, i) => `<tr class="${p.mes === pf.mes ? 'sel-linha' : ''}"><td><b>${rotuloMes(p.mes)}</b>${i === 0 ? ' <span class="nota">(o que falta)</span>' : ''}</td>${td(p, 'entradas', 'Entradas')}${td(p, 'contas', 'Contas e fixos')}${td(p, 'faturas', 'Faturas', p.parcelas ? '\n' + brl(p.parcelas) + ' são parcelas' : '')}${td(p, 'variaveis', 'Variáveis')}${td(p, 'compras', 'Compras aceitas')}<td class="r"><b>${brl(p.total)}</b></td><td class="r"><b class="${p.sobra < 0 ? 'neg' : 'pos'}">${brl(p.sobra)}</b></td>${proj ? `<td class="r"><span class="${proj[i].saldoFinal < 0 ? 'neg' : ''}">${brl(proj[i].saldoFinal)}</span></td>` : ''}${temSug ? td(p, 'sugestoes', 'Sugestões do Buyer (ainda não aceitas)') : ''}</tr>`).join('')}
    </table></div>
    <p class="nota">Previsto = contas e fixos + faturas em aberto (já descontando o que você pagou) + média de variáveis + compras que você aceitou no Buyer. ${proj ? '"Saldo no fim" já desconta o aporte planejado. ' : ''}As sugestões do Buyer só entram no total quando você aceita. Passe o mouse nos valores para ver os itens.</p></div>
    ${htmlJuros(c)}\n  `;
    h = h.slice(0, iP) + card + h.slice(fP);
  }
  return h;
};

// ------------------------------------------------------------ 3 JUROS NO PAINEL
function analiseJuros(c) {
  const m1 = somarMeses(MES, 1);
  const rot = Number(db.cfg.juros_rotativo) || 14;
  const pagos3 = arred2([0, 1, 2].reduce((s, i) => s + jurosMes(somarMeses(MES, -i)), 0));
  const pagos12 = arred2([...Array(12).keys()].reduce((s, i) => s + jurosMes(somarMeses(MES, -i)), 0));
  const proj = c.projecao;
  const p1 = proj[1];
  const itens = [];
  db.Cartoes.forEach(k => {
    const f = faturaCartao(k['Cartão'], m1), f0 = faturaAPagar(k['Cartão']);
    if (f0 && f0.m <= MES) itens.push({ nome: 'Fatura ' + k['Cartão'] + ' de ' + rotuloMes(f0.m), valor: f0.aberto, juros: rot, venc: f0.venc, tipo: 'fatura', agora: true });
    if (f.aberto > 0.009) itens.push({ nome: 'Fatura ' + k['Cartão'] + ' de ' + rotuloMes(m1), valor: f.aberto, juros: rot, venc: dataVenc(k, m1), tipo: 'fatura' });
  });
  db.Fixos.filter(f => f['Tipo'] === 'Saída' && fixoAtivoNoMes(f, m1) && Number(f['Juros % a.m.']) > 0 && !ehCartao(f['Conta/Cartão'])).forEach(f => {
    const p = m1.split('-').map(Number);
    itens.push({ nome: f['Descrição'], valor: Number(f['Valor']) || 0, juros: Number(f['Juros % a.m.']), venc: new Date(p[0], p[1] - 1, diaDoFixo(f, m1)), tipo: 'divida', f });
  });
  const semJuros = db.Fixos.filter(f => f['Tipo'] === 'Saída' && fixoAtivoNoMes(f, m1) && /d[ií]vida|financ|empr[eé]st/i.test(f['Categoria'] + ' ' + f['Descrição']) && !(Number(f['Juros % a.m.']) > 0));
  // dinheiro disponível para essas contas: saldo do fim deste mês + entradas do mês que vem - custos sem juros
  const custosSemJuros = arred2(p1.contas - itens.filter(x => x.tipo === 'divida').reduce((s, x) => s + x.valor, 0) + p1.variaveis + p1.compras);
  const faturaAgora = itens.filter(x => x.agora).reduce((s, x) => s + x.valor, 0);
  let caixa = arred2(proj[0].saldoFinal + faturaAgora + p1.entradas - custosSemJuros);
  const caixaIni = caixa;
  itens.sort((a, b) => b.juros - a.juros || a.venc - b.venc);
  itens.forEach(x => {
    const pago = Math.max(0, Math.min(x.valor, caixa));
    x.comDinheiro = arred2(pago); x.financiar = arred2(x.valor - pago); caixa = arred2(caixa - pago);
    x.custoSeFinanciar = arred2(x.financiar * x.juros / 100);
  });
  const parcJuros = somaV(db.Lancamentos.filter(l => Number(l['Juros']) > 0 && mesDe(l['Mês fatura'] || l['Data']) === m1));
  const dicas = [];
  const fat = itens.filter(x => x.tipo === 'fatura');
  if (fat.length) dicas.push('Pague as faturas inteiras até o vencimento (' + fat.map(x => x.nome.replace('Fatura ', '') + ' ' + dm(x.venc)).join(', ') + '). O rotativo e o parcelamento da fatura custam ~' + rot + '% ao mês, o juro mais caro que existe.');
  const fin = itens.filter(x => x.financiar > 0);
  if (fin.length) {
    const menor = fin.slice().sort((a, b) => a.juros - b.juros)[0];
    dicas.push('O dinheiro não cobre tudo: deixe para financiar ou negociar só ' + menor.nome + ' (' + String(menor.juros).replace('.', ',') + '% a.m., o menor juro da lista). Isso custa ~' + brl(fin.reduce((s, x) => s + x.custoSeFinanciar, 0)) + ' no mês.');
    if (Number(db.cfg.aporte_mensal) > 0) dicas.push('Antes de aportar ' + brl(db.cfg.aporte_mensal) + ' em ' + rotuloMes(m1) + ', quite o que tem juros: a reserva rende ~' + (Math.round(taxaMes(Number(db.cfg.cdi_aa) || 13) * 1000) / 10).toString().replace('.', ',') + '% ao mês e a dívida custa mais.');
  } else if (itens.length) dicas.push('Seu dinheiro cobre todas as contas com juros de ' + rotuloMes(m1) + '. Pague primeiro as de juros mais altos, na ordem da tabela.');
  const divida = itens.filter(x => x.tipo === 'divida').sort((a, b) => b.juros - a.juros)[0];
  if (divida && caixa > divida.valor * 2) dicas.push('Sobra ~' + brl(caixa) + ' depois das contas: use parte para antecipar parcelas de ' + divida.nome + ' (' + String(divida.juros).replace('.', ',') + '% a.m.). Peça o desconto dos juros futuros.');
  const sal = db.Fixos.filter(f => f['Tipo'] === 'Entrada' && ehSim(f['Ativo'])).sort((a, b) => b['Valor'] - a['Valor'])[0];
  if (sal) {
    const antes = itens.filter(x => x.venc.getDate() < Number(sal['Dia']));
    if (antes.length) dicas.push(antes.map(x => x.nome).join(', ') + ' vence antes do dia ' + sal['Dia'] + ' (' + sal['Descrição'] + '). Se puder, mude o vencimento para depois desse dia e evite atraso.');
  }
  const jurosParc3 = arred2(db.Lancamentos.filter(l => Number(l['Juros']) > 0 && [0, 1, 2].some(i => mesDe(l['Data']) === somarMeses(MES, -i))).reduce((s, l) => s + Number(l['Juros']), 0));
  if (jurosParc3 > 0) dicas.push('Você pagou ' + brl(jurosParc3) + ' de juros em compras parceladas nos últimos 3 meses. Prefira parcelar sem juros (o Buyer só sugere assim) ou pagar no Pix com desconto.');
  if (semJuros.length) dicas.push('Informe os juros de ' + semJuros.map(f => f['Descrição']).join(', ') + ' em Cadastro › Fixos e dívidas para eu ordenar os pagamentos certo.');
  return { m1, rot, pagos3, pagos12, itens, caixaIni, sobraDepois: caixa, parcJuros, dicas };
}

function htmlJuros(c) {
  let a;
  try { a = analiseJuros(c); } catch (e) { return ''; }
  const custoTotal = arred2(a.itens.reduce((s, x) => s + x.valor * x.juros / 100, 0));
  return `<div class="card secao" id="card-juros"><div class="linha" style="justify-content:space-between"><h2 style="margin:0">Juros: o que pagar primeiro em ${rotuloMes(a.m1)}</h2><span class="nota">rotativo do cartão considerado: ${String(a.rot).replace('.', ',')}% a.m.</span></div>
    <div class="kpis" style="margin-top:10px">
      <div class="kpi" data-tip="Juros pagos\nSoma do campo Juros dos lançamentos (compras parceladas com juros, financiamentos) nos últimos meses."><div class="rot">Juros pagos em 3 meses</div><div class="val ${a.pagos3 ? 'neg' : ''}">${brl(a.pagos3)}</div><div class="det">${brl(a.pagos12)} em 12 meses</div></div>
      <div class="kpi" data-tip="Contas com juros em ${rotuloMes(a.m1)}\nFaturas de cartão (se não pagar inteira, entra no rotativo) e fixos com juros ao mês informado."><div class="rot">Contas com juros em ${rotuloMes(a.m1)}</div><div class="val">${brl(a.itens.reduce((s, x) => s + x.valor, 0))}</div><div class="det">${a.itens.length} conta(s) · custo se atrasar tudo ~${brl(custoTotal)}/mês</div></div>
      <div class="kpi" data-tip="Dinheiro para essas contas\nSaldo previsto no fim deste mês + entradas de ${rotuloMes(a.m1)} − contas sem juros, variáveis e compras aceitas."><div class="rot">Dinheiro para pagar</div><div class="val ${a.caixaIni < 0 ? 'neg' : ''}">${brl(a.caixaIni)}</div><div class="det">${a.sobraDepois > 0 ? 'sobram ' + brl(a.sobraDepois) + ' depois' : 'não sobra nada'}</div></div>
    </div>
    ${a.itens.length ? `<div class="tabela"><table class="mini-tab">
      <tr><th>Conta</th><th>Vence</th><th class="r">Valor</th><th class="r">Juros a.m.</th><th>Como pagar</th></tr>
      ${a.itens.map(x => `<tr data-tip="${esc(x.nome + '\nJuros de ' + String(x.juros).replace('.', ',') + '% ao mês: atrasar 1 mês custaria ~' + brl(x.valor * x.juros / 100) + '.' + (x.financiar ? '\nCom o dinheiro previsto, ' + brl(x.financiar) + ' ficariam para financiar.' : ''))}"><td><b>${esc(x.nome)}</b></td><td>${dm(x.venc)}</td><td class="r">${brl(x.valor)}</td><td class="r">${String(x.juros).replace('.', ',')}%</td><td>${x.financiar <= 0 ? '<span class="pill ok">pagar com dinheiro</span>' : x.comDinheiro > 0 ? `<span class="pill aviso">${brl(x.comDinheiro)} com dinheiro · ${brl(x.financiar)} financiar</span>` : '<span class="pill erro">financiar ou negociar</span>'}</td></tr>`).join('')}
    </table></div>` : '<p class="nota">Nenhuma conta com juros prevista para o mês que vem.</p>'}
    ${a.parcJuros ? `<p class="nota">Também caem ${brl(a.parcJuros)} de parcelas com juros embutidos em ${rotuloMes(a.m1)} (já contratados).</p>` : ''}
    <h3 style="font-size:14px;margin:12px 0 4px">Como organizar para não pagar juros</h3>
    <ul class="dicas-juros">${a.dicas.map(d => `<li>${esc(d)}</li>`).join('') || '<li class="nota">Tudo certo: nada com juros à vista.</li>'}</ul>
  </div>`;
}

// ------------------------------------------------------------ 4 BUYER: conselho de compra dentro do limite
let buyerMesSel = null;
function limiteCompras() { return Number(db.cfg.orcamento_compras) || Number(db.cfg.teto_parcelas) || 0; }

/** Promoção: oferta marcada como promoção, no preço alvo, ou 10% abaixo do preço que você viu. */
function promoDe(r) {
  const it = r.item, base = Number(it['Valor estimado']) || 0, alvo = Number(it['Preço alvo']) || 0;
  const freteItem = Number(it['Frete (R$)']) || 0;
  const ofs = (it['Ofertas'] || []).filter(o => Number(o.preco) > 0).map(o => Object.assign({}, o, { total: arred2(Number(o.preco) + (o.frete === undefined || o.frete === '' ? freteItem : Number(o.frete) || 0)) })).sort((a, b) => a.total - b.total);
  const o = ofs[0];
  if (!o) return null;
  if (o.promocao || (alvo && o.total <= alvo) || (base && o.total <= (base + freteItem) * 0.9)) return { o, desc: base ? 1 - o.total / (base + freteItem) : 0 };
  return null;
}

/** Melhor dia para comprar em um cartão dentro de um mês: logo depois do fechamento (ou o primeiro dia possível). */
function diaNoCartao(k, mesCompra, dMin) {
  const p = mesCompra.split('-').map(Number);
  const fech = Number(k['Dia fechamento']);
  let d = new Date(p[0], p[1] - 1, Math.min(fech + 1, diasNoMes(p[0], p[1])));
  if (d < dMin) d = dMin;
  return d;
}

/**
 * Encaixa um item no limite mensal: a partir do mês de início, o primeiro mês e o menor número de parcelas
 * (sem juros) em que todas as parcelas cabem no limite, somando parcelas já lançadas, planos aceitos e as
 * sugestões anteriores. Entre as formas que cabem, a de menor custo (desconto no Pix, cashback).
 */
function encaixar(r, uso, lim, nFixo, usadoCartao) {
  const it = r.item, hj = hoje0();
  const promo = promoDe(r);
  const dp = parseData(it['Data prevista']);
  const inicio = promo ? hj : (dp && dp > hj ? dp : (r.best && r.best.ini > hj ? r.best.ini : (r.ini && r.ini > hj ? r.ini : hj)));
  const pix = Math.min(50, Number(it['Desconto Pix %']) || 0);
  const nSJ = Math.max(1, Math.min(24, Number(it['Sem juros até']) || 1));
  const nMax = Math.min(nSJ, Number(db.cfg.max_parcelas) || 24);
  const preco = promo ? arred2(promo.o.total) : r.precoEsperado;
  const cartoes = cartoesAtivos().filter(k => Number(k['Dia fechamento']) && Number(k['Dia vencimento']));
  const ns = nFixo ? [nFixo] : [...Array(nMax).keys()].map(i => i + 1);
  const opcoesMes = (mC, dMin, n) => {
    const cands = [];
    if (n === 1) cands.push({ forma: 'Pix ou débito', tipo: 'conta', n: 1, dia: dMin, f: mC, valorPago: arred2(preco * (1 - pix / 100)), cashback: 0, notas: [pix ? pix + '% de desconto no Pix' : 'à vista'] });
    cartoes.forEach(k => {
      const dia = r.urg === 'Urgente' || promo ? dMin : diaNoCartao(k, mC, dMin);
      if (mesChave(dia) !== mC) return;
      const livre = limiteDisponivel(k) - ((usadoCartao || {})[k['Cartão']] || 0);
      if (livre < preco) return;
      const vc = vencimentoCompra(dia, k);
      const cb = arred2(preco * (Number(k['% cashback']) || 0) / 100);
      cands.push({ forma: k['Cartão'], tipo: 'cartao', n, parcela: arred2(preco / n), dia, venc: vc.venc, dias: vc.dias, f: mesFaturaCartao(dia, k), valorPago: preco, cashback: cb,
        notas: [n > 1 ? n + 'x sem juros de ' + brl(preco / n) : 'à vista no cartão', '1ª fatura vence ' + dm(vc.venc)].concat(cb ? ['cashback ' + brl(cb)] : []) });
    });
    return cands.map(o => Object.assign(o, { parcela: arred2(o.valorPago / o.n), custo: arred2(o.valorPago - o.cashback) })).sort((a, b) => a.custo - b.custo || (b.dias || 0) - (a.dias || 0));
  };
  const cabe = o => { for (let k = 0; k < o.n; k++) if (lim && (uso[somarMeses(o.f, k)] || 0) + o.parcela > lim + 0.01) return false; return true; };
  const m0 = mesChave(inicio);
  for (let i = 0; i < 12; i++) {
    const mC = somarMeses(m0, i);
    const dMin = i === 0 ? inicio : new Date(Number(mC.slice(0, 4)), Number(mC.slice(5)) - 1, 1);
    for (const n of ns) {
      const o = opcoesMes(mC, dMin, n).find(cabe);
      if (o) return { m: mC, n, parcela: o.parcela, f: o.f, op: o, promo, inicio: m0, estoura: false, preco };
    }
    if (r.urg === 'Urgente' && !nFixo) {
      const o = opcoesMes(mC, dMin, nMax)[0] || opcoesMes(mC, dMin, 1)[0];
      if (o) return { m: mC, n: o.n, parcela: o.parcela, f: o.f, op: o, promo, inicio: m0, estoura: true, preco };
    }
  }
  return null;
}

function planoDeAceito(r) {
  const pl = r.item['Plano'];
  const dia = parseData(pl.dia) || hoje0();
  const op = { forma: pl.forma, tipo: pl.tipo, n: pl.n, parcela: pl.parcela, dia, venc: parseData(pl.venc) || null, valorPago: pl.total, cashback: pl.cashback || 0, custo: arred2(pl.total - (pl.cashback || 0)), notas: [pl.n > 1 ? pl.n + 'x de ' + brl(pl.parcela) : 'à vista'] };
  return { r, m: pl.m, n: pl.n, parcela: pl.parcela, f: pl.f, op, aceito: true, porque: pl.porque || [], preco: pl.total, promo: null, estoura: false };
}

/** O plano do Buyer: cabe tudo no limite? Recalculado a cada mudança (memo). */
function calcSugestao(recs) {
  const lim = limiteCompras();
  const meses = proximosMeses(MES, 24);
  const uso = {}, base = {}, comp = {};
  const add = (m, item) => { (comp[m] = comp[m] || []).push(item); uso[m] = arred2((uso[m] || 0) + item.v); };
  db.Lancamentos.forEach(l => {
    if (l['Tipo'] !== 'Saída' || !l['Parcela'] || !ehCartao(l['Conta/Cartão'])) return;
    const m = mesDe(l['Mês fatura']);
    if (!m || m < MES) return;
    const pp = String(l['Parcela']).split(' de ').map(Number);
    base[m] = arred2((base[m] || 0) + Number(l['Valor']));
    add(m, { nome: l['Descrição'] + ' ' + pp[0] + '/' + pp[1], v: Number(l['Valor']) || 0, tipo: 'parc', fim: pp[0] === pp[1], cartao: l['Conta/Cartão'] });
  });
  const plano = [], fora = [], porCartao = {}, usadoCartao = {};
  recs.filter(r => r.item['Plano'] && r.item['Plano'].f && r.status !== 'sem-valor').forEach(r => {
    const p = planoDeAceito(r);
    pagamentosDoPlano(r.item['Plano']).forEach(x => add(x.m, { nome: r.item['Item'] + (p.n > 1 ? ' ' + x.k + '/' + p.n : ''), v: x.v, tipo: 'aceito', idx: r.idx }));
    if (p.op.tipo === 'cartao') usadoCartao[p.op.forma] = (usadoCartao[p.op.forma] || 0) + p.preco;
    plano.push(p);
  });
  const lista = recs.filter(r => r.status !== 'sem-valor' && r.precoEsperado > 0 && !(r.item['Plano'] && r.item['Plano'].f))
    .slice().sort((a, b) => URGENCIAS.indexOf(a.urg) - URGENCIAS.indexOf(b.urg) || a.precoEsperado - b.precoEsperado);
  lista.forEach(r => {
    const usoAntes = Object.assign({}, uso), usadoAntes = Object.assign({}, usadoCartao);
    const e = encaixar(r, uso, lim, null, usadoCartao);
    if (!e) { fora.push({ r, motivo: lim ? 'não cabe no limite de ' + brl(lim) + '/mês nos próximos 12 meses, nem parcelando sem juros' : 'sem limite livre nos cartões' }); return; }
    for (let k = 0; k < e.n; k++) add(somarMeses(e.f, k), { nome: r.item['Item'] + (e.n > 1 ? ' ' + (k + 1) + '/' + e.n : ''), v: e.parcela, tipo: 'sug', idx: r.idx });
    if (e.op.tipo === 'cartao') usadoCartao[e.op.forma] = (usadoCartao[e.op.forma] || 0) + e.preco;
    const porque = [];
    if (e.promo) porque.push('promoção: ' + brl(e.promo.o.total) + ' em ' + (e.promo.o.loja || 'loja') + (e.promo.desc > 0.01 ? ' (' + Math.round(e.promo.desc * 100) + '% abaixo do preço que você viu)' : ''));
    if (r.best && r.best.ev && mesChave(r.best.ini) === e.m && !e.promo) porque.push(r.best.ev.nome + ' (~' + Math.round(r.best.desc * 100) + '% de desconto)');
    if (e.n > 1) porque.push(e.n + 'x sem juros para caber no limite');
    if (e.op.cashback) porque.push('cashback ' + brl(e.op.cashback));
    if (e.op.tipo === 'conta' && Number(r.item['Desconto Pix %'])) porque.push(r.item['Desconto Pix %'] + '% de desconto no Pix');
    const frete = r.oferta ? r.oferta.frete : 0;
    if (r.item['Tipo item'] !== 'Serviço') porque.push(frete ? 'frete ' + brl(frete) + ' incluído' : 'frete grátis');
    if (r.urg === 'Urgente') porque.push('é urgente');
    if (e.m > e.inicio) {
      const fins = [];
      for (let m = e.inicio; m < e.f; m = somarMeses(m, 1)) (comp[m] || []).filter(x => x.fim).forEach(x => fins.push(x.nome.replace(/ \d+\/\d+$/, '') + ' (' + brl(x.v) + ') termina em ' + rotuloMes(m)));
      porque.push('adiado para ' + rotuloMes(e.m) + ' para não passar do limite' + (fins.length ? ': ' + fins.slice(0, 2).join('; ') : ''));
    }
    if (e.estoura) porque.push('passa do limite, mas é urgente');
    if (e.op.tipo === 'cartao') { porCartao[e.m] = porCartao[e.m] || {}; porCartao[e.m][e.op.forma] = arred2((porCartao[e.m][e.op.forma] || 0) + e.preco); }
    plano.push(Object.assign({ r, porque, usoAntes, usadoAntes }, e));
  });
  return { orc: lim, lim, meses, uso, base, comp, plano, fora, porCartao };
}

// planoBuyer: a recomendação de cada item passa a seguir o plano dentro do limite (mesmo dia no calendário, nos avisos e no card)
const planoBuyerR2 = planoBuyer;
planoBuyer = memo('planoBuyer', function () {
  dentroDoBuyer = true;
  let recs;
  try { recs = planoBuyerR2(); } finally { dentroDoBuyer = false; }
  const s = calcSugestao(recs);
  recs.sug = s;
  const hj = hoje0();
  s.plano.forEach(p => {
    const r = p.r;
    r.plano2 = p; r.data = p.op.dia; r.pag = Object.assign({ notas: [] }, p.op);
    const dias = difDias(hj, p.op.dia);
    r.status = p.estoura ? 'atencao' : dias <= 3 ? 'agora' : 'aguardar';
    r.quando = (p.aceito ? 'Plano aceito: ' : p.promo ? 'Promoção: ' : '') + (dias <= 0 ? 'pode comprar agora' : dias <= 3 ? 'comprar até ' + dm(p.op.dia) : 'comprar a partir de ' + dm(p.op.dia));
    r.quando = r.quando[0].toUpperCase() + r.quando.slice(1);
    if (p.porque && p.porque.length) r.resumo = p.porque.slice(0, 3).join(' · ') + '.';
  });
  s.fora.forEach(f => { f.r.status = 'atencao'; f.r.fora2 = f.motivo; });
  return recs;
});
var sugestaoCompras = function (recs) { return (recs && recs.sug) || planoBuyer().sug; };

/** Seu saldo com e sem a compra (pela projeção de caixa). */
function impactoSaldo(p) {
  const proj = calcular().projecao;
  let acum = 0, minCom = Infinity, mesMin = '', ult = null;
  const pags = {};
  for (let k = 0; k < p.n; k++) pags[somarMeses(p.f, k)] = (pags[somarMeses(p.f, k)] || 0) + p.parcela;
  const sinal = p.aceito ? 1 : -1;
  const linhas = proj.map(r => {
    acum += pags[r.mes] || 0;
    const sem = p.aceito ? arred2(r.saldoFinal + acum) : r.saldoFinal, com = p.aceito ? r.saldoFinal : arred2(r.saldoFinal - acum);
    if (com < minCom) { minCom = com; mesMin = r.mes; }
    if (pags[r.mes]) ult = { mes: r.mes, sem, com };
    return { mes: r.mes, sem, com };
  });
  return { linhas, ult: ult || linhas[linhas.length - 1], minCom: arred2(minCom), mesMin, sinal };
}

function textoPlano(p) {
  const o = p.op, dias = difDias(hoje0(), o.dia);
  return `${dias <= 0 ? 'Compre agora' : 'Compre em <b>' + dm(o.dia) + '</b>'} no <b>${esc(o.forma)}</b>, ${p.n > 1 ? `<b>${p.n}x de ${brl(p.parcela)}</b> sem juros` : 'à vista'} (total ${brl(o.valorPago)}${o.cashback ? ', volta ' + brl(o.cashback) + ' de cashback' : ''}). ${p.n > 1 ? 'Pagamentos de ' + rotuloMes(p.f) + ' a ' + rotuloMes(somarMeses(p.f, p.n - 1)) : 'Sai em ' + rotuloMes(p.f)}.`;
}

function alternativas(p) {
  if (p.aceito || !p.usoAntes) return [];
  const nSJ = Math.max(1, Math.min(24, Number(p.r.item['Sem juros até']) || 1, Number(db.cfg.max_parcelas) || 24));
  const ns = [...new Set([1, 2, 3, 4, 6, 10, 12, nSJ])].filter(n => n <= nSJ && n !== p.n);
  return ns.map(n => encaixar(p.r, p.usoAntes, limiteCompras(), n, p.usadoAntes)).filter(Boolean).sort((a, b) => a.m < b.m ? -1 : a.m > b.m ? 1 : a.n - b.n).slice(0, 5);
}

function graficoLimite(s) {
  const meses = s.meses.slice(0, 12), lim = s.lim;
  const dados = meses.map(m => {
    const cp = s.comp[m] || [];
    const soma = t => arred2(cp.filter(x => x.tipo === t).reduce((a, x) => a + x.v, 0));
    return { m, parc: soma('parc'), ac: soma('aceito'), sg: soma('sug'), cp };
  });
  const max = Math.max(lim || 0, 100, ...dados.map(d => d.parc + d.ac + d.sg)) * 1.08;
  const H = 120;
  const tip = d => {
    const tot = arred2(d.parc + d.ac + d.sg);
    const fins = d.cp.filter(x => x.fim).map(x => x.nome);
    return rotuloMes(d.m) + ': ' + brl(tot) + (lim ? ' de ' + brl(lim) : '') + '\n• Parcelas já lançadas: ' + brl(d.parc) + '\n• Compras aceitas: ' + brl(d.ac) + '\n• Sugestões do Buyer: ' + brl(d.sg) +
      (lim ? '\n' + (tot > lim ? 'Passa do limite em ' + brl(tot - lim) : 'Livre: ' + brl(lim - tot)) : '') + (fins.length ? '\nTermina aqui: ' + fins.join(', ') : '') + '\nClique para ver a lista.';
  };
  return `<div class="lim-graf" style="--h:${H}px">
    ${lim ? `<div class="lim-linha" style="top:${H - lim / max * H}px" title="Seu limite: ${brl(lim)}"><span>limite ${brl(lim)}</span></div>` : ''}
    ${dados.map(d => {
      const tot = d.parc + d.ac + d.sg;
      return `<button type="button" class="lim-col ${buyerMesSel === d.m ? 'sel' : ''} ${lim && tot > lim + 0.01 ? 'estoura' : ''}" data-bmes="${d.m}" data-tip="${esc(tip(d))}" aria-label="${rotuloMes(d.m)}">
        <span class="lim-pilha"><i class="p-sug" style="height:${d.sg / max * H}px"></i><i class="p-ac" style="height:${d.ac / max * H}px"></i><i class="p-parc" style="height:${d.parc / max * H}px"></i></span>
        <span class="lim-rot">${nomeMesCurto(d.m)}</span></button>`;
    }).join('')}
  </div>
  <div class="legenda"><span><i style="background:var(--barra2)"></i>Parcelas já lançadas</span><span><i style="background:var(--primaria)"></i>Compras aceitas</span><span><i class="p-sug-leg"></i>Sugestões do Buyer</span><span><i class="tr-meta" style="background:var(--erro)"></i>Seu limite</span><span class="nota">Passe o mouse ou toque num mês.</span></div>`;
}

function detalheMesLimite(s, m) {
  const cp = (s.comp[m] || []).slice().sort((a, b) => ({ sug: 0, aceito: 1, parc: 2 }[a.tipo] - { sug: 0, aceito: 1, parc: 2 }[b.tipo]) || b.v - a.v);
  const tot = arred2(cp.reduce((a, x) => a + x.v, 0));
  const rotT = { parc: 'parcela', aceito: 'aceita', sug: 'sugestão' };
  return `<div class="lim-det"><div class="linha" style="justify-content:space-between"><b>${rotuloMes(m)}</b><span class="nota">${brl(tot)}${s.lim ? ' de ' + brl(s.lim) + ' · ' + (tot > s.lim ? '<span class="neg">passa ' + brl(tot - s.lim) + '</span>' : 'livre ' + brl(s.lim - tot)) : ''}</span></div>
    ${cp.map(x => `<div class="lin"><span class="marca ${x.tipo === 'parc' ? 'fecha' : 'compra'}">${rotT[x.tipo]}</span><span class="desc">${esc(x.nome)}${x.fim ? ' <span class="pill ok">última</span>' : ''}${x.cartao ? ' <span class="nota">' + esc(x.cartao) + '</span>' : ''}</span><b>${brl(x.v)}</b></div>`).join('') || '<p class="nota">Nada neste mês.</p>'}</div>`;
}

var htmlSugestao = function (recs) {
  const s = sugestaoCompras(recs);
  const urgOrd = p => (p.aceito ? 0 : 1) * 10 + URGENCIAS.indexOf(p.r.urg);
  const itens = s.plano.slice().sort((a, b) => a.op.dia - b.op.dia || urgOrd(a) - urgOrd(b));
  const proxMes = buyerMesSel || MES;
  const card = p => {
    const im = impactoSaldo(p);
    const alts = alternativas(p);
    const idx = p.r.idx, it = p.r.item;
    const tag = p.aceito ? '<span class="pill ok">aceito · na previsão</span>' : p.estoura ? '<span class="pill erro">passa do limite</span>' : p.promo ? '<span class="pill ok">promoção</span>' : '<span class="pill aviso">sugestão</span>';
    return `<div class="cons-item ${p.aceito ? 'aceito' : ''}" style="--urg:${URG_COR[p.r.urg]}">
      <div class="cons-cab"><b>${esc(it['Item'])}</b>${tag}<span class="nota">${esc(p.r.urg)}</span></div>
      <div class="cons-txt">${textoPlano(p)}</div>
      ${p.porque && p.porque.length ? `<div class="nota">Por quê: ${esc(p.porque.join(' · '))}</div>` : ''}
      <div class="cons-saldo" data-tip="${esc('Seu saldo projetado com e sem ' + it['Item'] + '\n' + im.linhas.slice(0, 8).map(l => '• ' + rotuloMes(l.mes) + ': sem ' + brl(l.sem) + ' · com ' + brl(l.com)).join('\n'))}">
        <span>Saldo em ${rotuloMes(im.ult.mes)}: sem a compra <b>${brl(im.ult.sem)}</b></span><span>com a compra <b class="${im.ult.com < 0 ? 'neg' : ''}">${brl(im.ult.com)}</b></span>
        ${im.minCom < 0 ? `<span class="neg">fica negativo em ${rotuloMes(im.mesMin)} (${brl(im.minCom)})</span>` : ''}
      </div>
      <div class="acoes">${p.aceito ? `<button class="btn sec peq" data-bx3="desfazer" data-idx="${idx}">Desfazer aceite</button>` : `<button class="btn peq" data-bx3="aceitar" data-idx="${idx}">Aceitar este plano</button>`}
        ${alts.length ? `<details class="alts"><summary>Outras opções (${alts.length})</summary>${alts.map(a => `<div class="lin"><span class="desc">${a.n > 1 ? a.n + 'x de ' + brl(a.parcela) : 'à vista'} no ${esc(a.op.forma)}, em ${dm(a.op.dia)}${a.estoura ? ' <span class="neg">passa do limite</span>' : ''}</span><button class="btn sec peq" data-bx3="aceitar" data-idx="${idx}" data-n="${a.n}">Aceitar</button></div>`).join('')}</details>` : ''}
      </div>
    </div>`;
  };
  const livreAgora = s.lim ? arred2(s.lim - (s.uso[MES] || 0)) : 0;
  return `<div class="card secao" id="card-sugestao">
    <div class="agente-topo"><div class="avatar" aria-hidden="true">B</div><div style="flex:1"><h2>O que comprar em cada mês</h2><div class="nota">Aqui você vê quando cada desejo cabe no seu limite mensal de parcelas e compras. O Buyer soma as parcelas que você já tem, vê quando elas terminam e encaixa cada item no primeiro mês possível, com o menor número de parcelas sem juros, pelo menor custo (Pix com desconto, cashback, frete, datas comerciais e urgência). Se achar uma promoção, sugere comprar agora. Aceite o plano para ele entrar na sua previsão de custos.</div></div></div>
    <div class="linha" style="margin-bottom:10px"><label for="orc-compras" style="margin:0">Meu limite por mês para parcelas e compras</label><input id="orc-compras" inputmode="decimal" style="max-width:140px" value="${Number(db.cfg.orcamento_compras) ? String(db.cfg.orcamento_compras).replace('.', ',') : ''}" placeholder="${db.cfg.teto_parcelas ? String(db.cfg.teto_parcelas).replace('.', ',') : 'R$ 0,00'}"><button class="btn peq" data-bx2="orc">Salvar</button><span class="nota">${Number(db.cfg.orcamento_compras) ? '' : 'usando o teto de parcelas (' + brl(db.cfg.teto_parcelas) + ') · '}livre em ${rotuloMes(MES)}: <b class="${livreAgora < 0 ? 'neg' : ''}">${brl(livreAgora)}</b></span></div>
    ${graficoLimite(s)}
    ${detalheMesLimite(s, proxMes)}
    <h3 style="font-size:14px;margin:14px 0 6px">Conselho para cada desejo</h3>
    <div class="cons-lista">${itens.map(card).join('') || '<p class="nota">Inclua um desejo em "Quero comprar" com o preço que você viu.</p>'}</div>
    ${s.fora.length ? `<div class="msg erro">Não couberam: ${s.fora.map(f => `<b>${esc(f.r.item['Item'])}</b> (${brl(f.r.precoEsperado)}, ${esc(f.motivo)})`).join('; ')}. Aumente o limite, informe mais parcelas sem juros ou espere uma promoção.</div>` : ''}
  </div>`;
};

// Agente Buyer: a caixa que já existe, com o plano novo
painelAgente = function (recs) {
  const s = sugestaoCompras(recs);
  const grupo = st => recs.filter(r => r.status === st);
  const li = r => `<li data-tip="${esc(r.item['Item'] + '\n' + (r.plano2 ? textoPlano(r.plano2).replace(/<[^>]+>/g, '') : r.resumo || ''))}"><b>${esc(r.item['Item'])}</b>: ${esc(r.quando)}${r.pag ? `, ${esc(r.pag.forma)}${r.pag.n > 1 ? ' ' + r.pag.n + 'x de ' + brl(r.pag.parcela) : ''}` : ''}${r.plano2 && r.plano2.aceito ? ' <span class="pill ok">aceito</span>' : ''}</li>`;
  const agora = grupo('agora'), aguardar = grupo('aguardar'), atencao = grupo('atencao'), semValor = grupo('sem-valor');
  const prox = eventosEntre(hoje0(), addDias(hoje0(), 365)).filter(e => !e.alta && Math.max(...Object.values(e.desc).concat([0])) >= 0.15)[0];
  const ecoTotal = arred2(recs.reduce((t, r) => t + (r.economia > 0 ? r.economia : 0), 0));
  const aceitos = s.plano.filter(p => p.aceito).length;
  return `<div class="card secao">
    <div class="agente-topo"><div class="avatar" aria-hidden="true">B</div><div><h2>Agente Buyer</h2><div class="nota">Aqui você vê o resumo do plano: o que comprar agora, o que esperar e o que precisa da sua atenção. ${aceitos} plano(s) aceito(s) já estão na sua previsão.${ecoTotal ? ` Seguindo o plano, a economia estimada é de <b class="pos">${brl(ecoTotal)}</b>.` : ''}</div></div></div>
    <div class="baloes">
      <div class="balao"><h4><span class="bolinha" style="background:var(--ok)"></span>Comprar agora</h4>${agora.length ? `<ul>${agora.map(li).join('')}</ul>` : '<p class="nota">Nada para agora.</p>'}</div>
      <div class="balao"><h4><span class="bolinha" style="background:#f9ab00"></span>Esperar a data do plano</h4>${aguardar.length ? `<ul>${aguardar.map(li).join('')}</ul>` : '<p class="nota">Nada aguardando.</p>'}</div>
      <div class="balao"><h4><span class="bolinha" style="background:var(--erro)"></span>Atenção</h4>${atencao.length || semValor.length ? `<ul>${atencao.map(r => `<li><b>${esc(r.item['Item'])}</b>: ${esc(r.fora2 || (r.plano2 && r.plano2.estoura ? 'é urgente e passa do seu limite do mês' : 'veja o card'))}.</li>`).join('')}${semValor.map(r => `<li><b>${esc(r.item['Item'])}</b>: sem valor, informe o preço.</li>`).join('')}</ul>` : '<p class="nota">Tudo cabe no seu limite.</p>'}</div>
      ${prox ? `<div class="balao" data-tip="${esc(prox.nome + '\n' + prox.dica)}"><h4><span class="bolinha" style="background:var(--roxo)"></span>Próxima data forte</h4><p style="margin:0"><b>${esc(prox.nome)}</b>${prox.aprox ? ' (data aproximada)' : ''}, ${prox.inicio <= hoje0() ? 'acontecendo agora' : dm(prox.inicio) + ', em ' + difDias(hoje0(), prox.inicio) + ' dia(s)'}.</p><p class="nota" style="margin:6px 0 0">${esc(prox.dica)}</p></div>` : ''}
    </div>
    <h3 class="secao" style="font-size:14px;color:var(--texto);margin-bottom:0">Próximos 6 meses</h3>
    ${linhaTempo(recs)}
    <p class="nota">Faixas amarelas: datas comerciais. Pontos: o dia em que o plano manda comprar cada item, na cor da urgência. Descontos médios são estimativas do varejo brasileiro, não garantia de preço.</p>
  </div>`;
};

// card do item: o plano dentro do limite e as opções parecidas encontradas
const cardItemR2 = cardItem;
cardItem = function (r) {
  let h = cardItemR2(r);
  const p = r.plano2;
  if (p) {
    const im = impactoSaldo(p);
    const extra = `<div class="como nota">${p.aceito ? '✓ Plano aceito, já na sua previsão. ' : 'Dentro do seu limite mensal. '}Saldo em ${rotuloMes(im.ult.mes)}: sem a compra ${brl(im.ult.sem)} · com ela ${brl(im.ult.com)}</div>${p.aceito ? '' : `<button class="btn peq" data-bx3="aceitar" data-idx="${r.idx}" style="margin:4px 0">Aceitar plano</button>`}`;
    h = h.replace(/<div class="rec">(\s*<div class="quando">[^<]*<\/div>)/, (x, q) => '<div class="rec plano2">' + q + extra);
  } else if (r.fora2) h = h.replace('<div class="rec">', `<div class="rec"><div class="alerta">${esc(r.fora2)}.</div></div><div class="rec">`);
  const parecidas = (r.item['Ofertas'] || []).filter(o => o.semelhante || o.titulo);
  if (parecidas.length) {
    h = h.replace('<div class="nota" style="margin-top:6px">Comparar preço em:</div>', `<div class="nota" style="margin-top:6px">Opções iguais ou parecidas que a busca achou:</div>${parecidas.map(o => `<div class="oferta"><span class="loja">${o.semelhante ? '<span class="pill aviso">parecido</span> ' : '<span class="pill ok">igual</span> '}${linkSeguro(o.link) ? `<a href="${esc(linkSeguro(o.link))}" target="_blank" rel="noopener">${esc(o.titulo || o.loja)}</a>` : esc(o.titulo || o.loja)} <span class="nota">${esc(o.loja || '')}${o.promocao ? ' · promoção' : ''}</span></span><b>${brl(o.preco)}</b></div>`).join('')}<div class="nota" style="margin-top:6px">Comparar preço em:</div>`);
  }
  return h;
};

// importação de preços: aceita opções parecidas e promoções
importarPrecos = function (txt) {
  const j = JSON.parse(txt);
  const lista = Array.isArray(j) ? j : j.precos;
  if (!Array.isArray(lista)) throw new Error('o arquivo não tem a lista "precos"');
  let n = 0, ign = 0;
  lista.forEach(p => {
    const it = db.Compras_Futuras.find(c => normalizarTexto(c['Item']) === normalizarTexto(p.item));
    const preco = Number(p.preco);
    if (!it || !(preco > 0)) { ign++; return; }
    it['Ofertas'] = it['Ofertas'] || [];
    const link = linkSeguro(p.link), data = String(p.data || diaChave(HOJE)).slice(0, 10);
    if (it['Ofertas'].some(o => o.loja === p.loja && Number(o.preco) === preco && o.data === data && (o.titulo || '') === String(p.titulo || '').slice(0, 120))) { ign++; return; }
    const o = { loja: String(p.loja || dominio(link) || 'loja').slice(0, 60), preco: arred2(preco), frete: p.frete === undefined ? undefined : arred2(Number(p.frete) || 0), link, data, busca: true };
    if (p.titulo) o.titulo = String(p.titulo).slice(0, 120);
    if (p.semelhante) o.semelhante = true;
    if (p.promocao) o.promocao = true;
    it['Ofertas'].push(o);
    it['Ofertas'] = it['Ofertas'].slice(-20);
    n++;
  });
  return { n, ign };
};

// ao incluir um desejo, já mostra onde ele entra no plano
const salvarWishR2 = salvarWish;
salvarWish = function (form) {
  const novo = buyerEdit === null, nome = (form.querySelector('[name="Item"]') || {}).value || '';
  const editado = buyerEdit !== null ? db.Compras_Futuras[buyerEdit] : null;
  salvarWishR2(form);
  if (!buyerMsg || !buyerMsg.ok) return;
  if (editado) { delete editado['Plano']; guardar(); }
  invalidar();
  const r = planoBuyer().find(x => normalizarTexto(x.item['Item']) === normalizarTexto(nome));
  if (r && r.plano2) buyerMsg.texto.push('Plano: ' + textoPlano(r.plano2).replace(/<[^>]+>/g, '') + ' Já aparece no calendário. Aceite em "O que comprar em cada mês" para entrar na sua previsão.');
  else if (r && r.fora2) buyerMsg.texto.push('Não coube no seu limite: ' + r.fora2 + '.');
  else if (r && r.status === 'sem-valor') buyerMsg.texto.push('Informe o preço que você viu para eu planejar.');
  buyerMsg.topo = true;
  if (novo) buyerMesSel = r && r.plano2 ? r.plano2.f : buyerMesSel;
};
const confirmarCompraR2 = confirmarCompra;
confirmarCompra = function (idx, box) { const it = db.Compras_Futuras[idx]; confirmarCompraR2(idx, box); if (buyerMsg && buyerMsg.ok && it) delete it['Plano']; };

function aceitarPlano(idx, n) {
  invalidar();
  const recs = planoBuyer();
  let p = recs.sug.plano.find(x => x.r.idx === idx && !x.aceito);
  if (!p) return;
  if (n && n !== p.n) { const e = encaixar(p.r, p.usoAntes, limiteCompras(), n, p.usadoAntes); if (!e) return; p = Object.assign({}, p, e, { porque: p.porque.filter(x => !/sem juros para caber|adiado/.test(x)).concat(e.n > 1 ? [e.n + 'x sem juros (sua escolha)'] : ['à vista (sua escolha)']) }); }
  const it = db.Compras_Futuras[idx];
  it['Plano'] = { m: p.m, n: p.n, parcela: p.parcela, total: p.op.valorPago, forma: p.op.forma, tipo: p.op.tipo, dia: diaChave(p.op.dia), venc: p.op.venc ? diaChave(p.op.venc) : '', f: p.f, cashback: p.op.cashback || 0, porque: p.porque, aceitoEm: diaChave(HOJE) };
  guardar();
  buyerMsg = { ok: true, topo: true, texto: ['Plano de "' + it['Item'] + '" aceito: ' + (p.n > 1 ? p.n + 'x de ' + brl(p.parcela) : 'à vista ' + brl(p.op.valorPago)) + ' no ' + p.op.forma + ', a partir de ' + dm(p.op.dia) + '. Ele já entrou na sua previsão de custos (Painel, Projeção de caixa e avisos).'] };
  buyerMesSel = p.f;
}

document.addEventListener('click', e => {
  const t = e.target.closest && e.target.closest('button');
  if (!t) return;
  if (t.dataset.rfat !== undefined && abaAtual === 'cadastro') { lerRapido(); const f = faturaAPagar(t.dataset.rfat); if (f) rapido.valor = String(f.aberto).replace('.', ','); render(); return; }
  if (t.dataset.pagfat) { prepararPagamento(t.dataset.pagfat); return; }
  if (abaAtual !== 'buyer') return;
  if (t.dataset.bmes) { buyerMesSel = buyerMesSel === t.dataset.bmes ? null : t.dataset.bmes; render(); const c = document.getElementById('card-sugestao'); if (c) { const d = c.querySelector('.lim-det'); if (d) d.scrollIntoView({ block: 'nearest' }); } return; }
  const a = t.dataset.bx3;
  if (!a) return;
  const idx = Number(t.dataset.idx);
  if (a === 'aceitar') aceitarPlano(idx, Number(t.dataset.n) || 0);
  else if (a === 'desfazer') { const it = db.Compras_Futuras[idx]; delete it['Plano']; guardar(); buyerMsg = { ok: true, topo: true, texto: ['Plano de "' + it['Item'] + '" desfeito: saiu da sua previsão e voltou a ser sugestão.'] }; }
  render(); window.scrollTo(0, 0);
});
document.addEventListener('change', e => {
  if (e.target.id === 'rap-dest' && abaAtual === 'cadastro') {
    lerRapido();
    if (ehCartao(rapido.dest)) { const f = faturaAPagar(rapido.dest); if (f && !rapido.valor) rapido.valor = String(f.aberto).replace('.', ','); if (!rapido.desc) rapido.desc = 'Pagamento fatura ' + rapido.dest + (f ? ' ' + rotuloMes(f.m) : ''); }
    render(); const el = document.getElementById('rap-dest'); if (el) el.focus();
  }
});


// Parcelas por cartão: quanto já foi pago e o botão de pagar
telaParcelas = function (c) {
  const prox = somarMeses(MES, 1);
  const linhaFat = (nome, m, rot) => {
    const f = faturaCartao(nome, m);
    const x = faturasCartao(nome).meses[m];
    const st = !f.total ? '<span class="nota">sem compras</span>' : f.paga ? '<span class="pill ok">paga</span>' : x && x.vencida ? `<span class="pill erro">vencida · falta ${brl(f.aberto)}</span>` : f.pago ? `<span class="pill aviso">pagou ${brl(f.pago)} · falta ${brl(f.aberto)}</span>` : '<span class="pill aviso">em aberto</span>';
    return `<div class="fat-lin" data-tip="${esc(linhasTip('Fatura ' + nome + ' de ' + rotuloMes(m), (x ? x.linhas : []).map(l => [l['Descrição'] + (l['Parcela'] ? ' ' + l['Parcela'] : '') + ' (' + dataBR(l['Data']) + ')', Number(l['Valor'])]), f.total))}"><span>${rot}</span><b>${brl(f.total)}</b></div><div class="nota">${brl(f.parcelas)} em parcelas · ${brl(f.avista)} à vista · ${st}</div>`;
  };
  const cards = cartoesAtivos().map(k => {
    const nome = k['Cartão'], v = vencimentoProximo(k), ap = faturaAPagar(nome);
    return `<div class="card fatura-card" style="border-top:4px solid ${corCartao(nome)}">
      <div class="linha" style="justify-content:space-between"><h3 style="margin:0;color:var(--texto);font-weight:700">${esc(nome)}</h3>${v ? `<span class="pill ${v.paga ? 'ok' : v.dias <= 3 ? 'erro' : 'aviso'}">${v.paga ? 'paga' : 'vence ' + dm(v.data)}</span>` : ''}</div>
      ${linhaFat(nome, MES, 'Fatura de ' + rotuloMes(MES))}
      ${linhaFat(nome, prox, 'Fatura de ' + rotuloMes(prox))}
      ${ap ? `<button class="btn peq" data-pagfat="${esc(nome)}" style="margin-top:10px">Pagar fatura de ${rotuloMes(ap.m)} (${brl(ap.aberto)})</button>` : ''}
    </div>`;
  }).join('');
  const totA = arred2(cartoesAtivos().reduce((s, k) => s + faturaCartao(k['Cartão'], MES).total, 0)), totB = arred2(cartoesAtivos().reduce((s, k) => s + faturaCartao(k['Cartão'], prox).total, 0));
  const abertoTot = arred2(cartoesAtivos().reduce((s, k) => s + faturaCartao(k['Cartão'], MES).aberto + faturaCartao(k['Cartão'], prox).aberto, 0));
  return `<div class="card"><h2>Total gasto em cada cartão</h2>
    <div class="grade">${cards || '<p class="nota">Nenhum cartão ativo.</p>'}</div>
    <p class="nota" style="margin-bottom:0">Somando todos os cartões: <b>${brl(totA)}</b> na fatura de ${rotuloMes(MES)} e <b>${brl(totB)}</b> na de ${rotuloMes(prox)}; falta pagar <b>${brl(abertoTot)}</b>. Para pagar, lance uma Transferência da sua conta para o cartão (o botão Pagar fatura já preenche). Passe o mouse no valor da fatura para ver as compras.</p></div>
    <div class="secao">${telaParcelasV0(c)}</div>`;
};

// Cadastro: faturas a pagar e o saldo de cada conta
const telaCadastroR2 = telaCadastro;
telaCadastro = function (c) {
  let h = telaCadastroR2(c);
  const abertas = db.Cartoes.map(k => Object.assign({ nome: k['Cartão'] }, faturaAPagar(k['Cartão']) || {})).filter(x => x.aberto);
  const totAb = arred2(abertas.reduce((s, x) => s + x.aberto, 0));
  const contas = contasCaixa().concat(db.Contas.filter(c => ehSim(c['Ativa']) && c['Tipo'] === 'Investimento'));
  const tipContas = 'Saldo das contas (calculado)\n' + contas.map(c => '• ' + c['Conta'] + ': ' + brl(saldoConta(c['Conta'])) + (c['Tipo'] === 'Investimento' ? ' (investimento)' : '')).join('\n') + '\nSaldo informado + entradas − saídas e transferências lançadas depois da data do saldo.';
  h = h.replace(/<div class="kpi"><div class="rot">Saldo do mês<\/div>/, `<div class="kpi" data-tip="${esc(tipContas)}"><div class="rot">Saldo do mês</div>`);
  const kpiFat = `<div class="kpi" data-tip="${esc(linhasTip('Faturas a pagar', abertas.map(x => [x.nome + ' de ' + rotuloMes(x.m) + (x.vencida ? ' (vencida)' : ' (vence ' + dm(x.venc) + ')'), x.aberto]), totAb))}"><div class="rot">Faturas a pagar</div><div class="val">${brl(totAb)}</div><div class="det">${abertas.length ? abertas.map(x => esc(x.nome) + ' ' + dm(x.venc)).join(' · ') : 'tudo pago'}</div>${abertas.length ? `<button class="btn sec peq" data-pagfat="${esc(abertas[0].nome)}" style="margin-top:6px">Pagar ${esc(abertas[0].nome)}</button>` : ''}</div>`;
  h = h.replace('<div class="kpi"><div class="rot">Parcelas em aberto</div>', kpiFat + '<div class="kpi"><div class="rot">Parcelas em aberto</div>');
  if (planAtual === 'Contas') {
    const tab = `<div class="card secao" style="margin-top:0"><h2>Saldo das suas contas</h2><div class="tabela"><table class="mini-tab"><tr><th>Conta</th><th class="r">Saldo informado</th><th>Em</th><th class="r">Movimentos depois</th><th class="r">Saldo calculado</th></tr>
      ${contas.map(c => { const mv = movimentosConta(c['Conta']); const s = arred2(mv.reduce((a, x) => a + x.v, 0)); return `<tr data-tip="${esc(linhasTip('Movimentos de ' + c['Conta'], mv.map(x => [x.l['Descrição'] + ' (' + dataBR(x.l['Data']) + ')', x.v]), s))}"><td><b>${esc(c['Conta'])}</b></td><td class="r">${brl(c['Saldo atual'])}</td><td>${dataBR(c['Atualizado em'])}</td><td class="r ${s < 0 ? 'neg' : s > 0 ? 'pos' : ''}">${brl(s)}</td><td class="r"><b>${brl(saldoConta(c['Conta']))}</b></td></tr>`; }).join('')}
    </table></div><p class="nota">Quando você corrige o saldo informado de uma conta, a data muda para hoje e o cálculo recomeça dali.</p></div>`;
    h = h.replace('<div class="card secao">' + subabasCadastro(), '<div class="card secao">' + subabasCadastro() + tab);
  }
  return h;
};

// avisos: fatura vencida e promoção que cabe no limite
const gerarAvisosR2 = gerarAvisos;
gerarAvisos = function () {
  const av = gerarAvisosR2();
  db.Cartoes.forEach(k => {
    const f = faturaAPagar(k['Cartão']);
    if (f && f.vencida) av.unshift({ id: 'fatvenc|' + k['Cartão'] + '|' + f.m, tipo: 'vencimento', titulo: 'Fatura do ' + k['Cartão'] + ' venceu e não está paga', texto: 'Faltam ' + brl(f.aberto) + ' da fatura de ' + rotuloMes(f.m) + '. Se já pagou, lance a transferência da conta para o cartão. O rotativo custa ~' + (db.cfg.juros_rotativo || 14) + '% ao mês.', aba: 'parcelas', nivel: 'erro' });
  });
  try {
    (planoBuyer().sug.plano || []).filter(p => p.promo && !p.aceito).forEach(p => av.push({ id: 'promo|' + p.r.item['Item'] + '|' + p.promo.o.total, tipo: 'preco', titulo: 'Promoção: ' + p.r.item['Item'] + ' cabe no seu limite', texto: brl(p.promo.o.total) + ' em ' + (p.promo.o.loja || 'loja') + ', ' + (p.n > 1 ? p.n + 'x de ' + brl(p.parcela) : 'à vista') + ' no ' + p.op.forma + '.', aba: 'buyer', nivel: 'ok' }));
  } catch (e) { /* sem plano */ }
  return av;
};
const dicasAssessorR2 = dicasAssessor;
dicasAssessor = function () {
  const d = dicasAssessorR2();
  try {
    const a = analiseJuros(calcular());
    if (a.itens.some(x => x.financiar > 0)) d.custos.unshift({ t: 'Organize os pagamentos de ' + rotuloMes(a.m1) + ' para não pagar juros', d: a.dicas.slice(0, 2).join(' '), aba: 'painel' });
  } catch (e) { /* sem análise */ }
  return d;
};

// ------------------------------------------------------------ 5 DETALHES AO PASSAR O MOUSE (ou tocar, no celular)
const tipEl = document.createElement('div');
tipEl.id = 'tip'; tipEl.hidden = true; tipEl.setAttribute('role', 'tooltip');
document.body.appendChild(tipEl);
let tipAlvo = null;
function esconderTip() { tipEl.hidden = true; tipAlvo = null; }
function posicionarTip(el, x, y) {
  const r = el.getBoundingClientRect(), w = tipEl.offsetWidth, h = tipEl.offsetHeight;
  const cx = x !== undefined ? x : r.left + r.width / 2, cy = y !== undefined ? y : r.top;
  let left = cx - w / 2, top = cy - h - 12;
  if (top < 6) top = (y !== undefined ? y : r.bottom) + 14;
  left = Math.max(6, Math.min(left, window.innerWidth - w - 6));
  tipEl.style.left = left + 'px'; tipEl.style.top = top + 'px';
}
function mostrarTip(el, x, y) {
  const t = el.getAttribute('data-tip');
  if (!t) return;
  const ls = t.split('\n');
  tipEl.innerHTML = '<b>' + esc(ls[0]) + '</b>' + ls.slice(1).map(esc).join('<br>');
  tipEl.hidden = false; tipAlvo = el;
  posicionarTip(el, x, y);
}
document.addEventListener('mouseover', e => {
  const el = e.target.closest && e.target.closest('[data-tip]');
  if (!el) { if (tipAlvo) esconderTip(); return; }
  if (el !== tipAlvo) mostrarTip(el, e.clientX, e.clientY);
});
document.addEventListener('mousemove', e => { if (tipAlvo && !tipEl.hidden) posicionarTip(tipAlvo, e.clientX, e.clientY); });
document.addEventListener('focusin', e => { const el = e.target.closest && e.target.closest('[data-tip]'); if (el) mostrarTip(el); });
document.addEventListener('focusout', () => esconderTip());
window.addEventListener('scroll', () => { if (tipAlvo && !tipEl.hidden) { if (document.body.contains(tipAlvo)) posicionarTip(tipAlvo); else esconderTip(); } }, true);
document.addEventListener('touchstart', e => {
  const el = e.target.closest && e.target.closest('[data-tip]');
  if (!el) { esconderTip(); return; }
  const t = e.touches && e.touches[0];
  mostrarTip(el, t ? t.clientX : undefined, t ? t.clientY - 30 : undefined);
}, { passive: true });

function listaGastos(ls, max) {
  const o = ls.slice().sort((a, b) => Number(b['Valor']) - Number(a['Valor']));
  return o.slice(0, max || 10).map(l => '• ' + l['Descrição'] + (l['Parcela'] ? ' (' + l['Parcela'] + ')' : '') + (l['Categoria'] ? ' · ' + l['Categoria'] : '') + ': ' + brl(l['Valor'])).join('\n') + (o.length > (max || 10) ? '\n… e mais ' + (o.length - (max || 10)) : '');
}

/** Põe os detalhes nos elementos que a tela acabou de desenhar. */
function enriquecerTela() {
  const raiz = document.getElementById('conteudo');
  if (!raiz) return;
  // semana do Buyer: cada valor por cartão e por dia mostra a lista de gastos
  const tab = raiz.querySelector('table.cal');
  if (tab) {
    const linhas = linhasCalendario();
    const ths = [...tab.querySelectorAll('th[data-dia]')];
    const dias = ths.map(th => th.dataset.dia);
    const saidas = db.Lancamentos.filter(l => l['Tipo'] === 'Saída');
    const doDia = k => saidas.filter(l => dataK(l['Data']) === k);
    ths.forEach(th => { const ls = doDia(th.dataset.dia); if (ls.length) th.setAttribute('data-tip', dataBR(th.dataset.dia) + ': ' + brl(somaV(ls)) + '\n' + listaGastos(ls)); });
    const trs = [...tab.querySelectorAll('tr')].slice(1, 1 + linhas.length);
    trs.forEach((tr, i) => {
      const ln = linhas[i];
      if (!ln) return;
      [...tr.querySelectorAll('td.v')].forEach((td, j) => {
        const ls = doDia(dias[j]).filter(ln.filtro);
        if (ls.length) td.setAttribute('data-tip', ln.nome + ' em ' + dataBR(dias[j]) + ': ' + brl(somaV(ls)) + '\n' + listaGastos(ls));
      });
      const nomeTd = tr.querySelector('td');
      if (nomeTd && ln.cartao) {
        const ap = faturaAPagar(ln.nome), v = vencimentoProximo(ln.cartao);
        nomeTd.setAttribute('data-tip', ln.nome + '\nLimite livre: ' + brl(limiteDisponivel(ln.cartao)) + '\nFecha dia ' + ln.cartao['Dia fechamento'] + ' · vence dia ' + ln.cartao['Dia vencimento'] + (ap ? '\nFalta pagar ' + brl(ap.aberto) + ' (fatura de ' + rotuloMes(ap.m) + ')' : '\nSem fatura em aberto') + (v && v.paga ? '\nFatura deste mês paga' : ''));
      }
    });
  }
  // mês do Buyer: cada dia mostra o que foi gasto e o que está previsto
  raiz.querySelectorAll('.cm-dia[data-dia2]').forEach(b => {
    const k = b.dataset.dia2, ls = db.Lancamentos.filter(l => l['Tipo'] === 'Saída' && dataK(l['Data']) === k);
    const marcas = [...b.querySelectorAll('.marca')].map(m => '• ' + m.textContent + (m.title ? ' (' + m.title + ')' : ''));
    if (ls.length || marcas.length) b.setAttribute('data-tip', dataBR(k) + (ls.length ? ': ' + brl(somaV(ls)) : '') + (ls.length ? '\n' + listaGastos(ls, 8) : '') + (marcas.length ? '\nPrevisto:\n' + marcas.join('\n') : ''));
  });
  // Painel: meses do gráfico e categorias
  raiz.querySelectorAll('g.evol-mes[data-pmes]').forEach(g => {
    const m = g.dataset.pmes;
    g.querySelectorAll('title').forEach(t => t.remove());
    if (m <= MES) {
      const sai = saidasFiltradas(m), ent = entradasFiltradas(m);
      const cats = Object.entries(agrupar(sai, 'Categoria')).sort((a, b) => b[1] - a[1]).slice(0, 5);
      g.setAttribute('data-tip', rotuloMes(m) + (m === MES ? ' (até hoje)' : '') + '\nEntradas: ' + brl(somaV(ent)) + '\nSaídas: ' + brl(somaV(sai)) + '\nSaldo: ' + brl(somaV(ent) - somaV(sai)) + (cats.length ? '\nMaiores gastos:\n' + cats.map(([k, v]) => '• ' + k + ': ' + brl(v)).join('\n') : '') + '\nClique para ver o mês.');
    } else {
      const p = prevMes(m, filtroPainel());
      g.setAttribute('data-tip', rotuloMes(m) + ' (previsão)\nEntradas: ' + brl(p.entradas) + '\n• Contas e fixos: ' + brl(p.contas) + '\n• Faturas de cartão: ' + brl(p.faturas) + '\n• Variáveis (média): ' + brl(p.variaveis) + '\n• Compras aceitas: ' + brl(p.compras) + '\nTotal: ' + brl(p.total) + ' · sobra ' + brl(p.sobra));
    }
  });
  raiz.querySelectorAll('.cat-row').forEach(b => {
    const nome = b.querySelector('.cat-nome') && b.querySelector('.cat-nome').textContent;
    if (!nome) return;
    const campo = pf.cat ? 'Subcategoria' : 'Categoria';
    const ls = saidasFiltradas(pf.mes).filter(l => (l[campo] || (campo === 'Subcategoria' ? '(sem subcategoria)' : '(sem categoria)')) === nome);
    b.removeAttribute('title');
    if (ls.length) b.setAttribute('data-tip', nome + ' em ' + rotuloMes(pf.mes) + ': ' + brl(somaV(ls)) + '\n' + listaGastos(ls, 8));
  });
  descreverCards(raiz);
  dicasKpi(raiz);
}

// ------------------------------------------------------------ 6 UMA FRASE EM CADA CARD, FALANDO COM VOCÊ
const DESCRICOES = [
  [/^Painel$/, 'Aqui você acompanha o mês: quanto entrou, quanto saiu, para onde foi o dinheiro e o que vem pela frente. Passe o mouse (ou toque) nos números, barras e meses para ver o detalhe.'],
  [/^Gastos por categoria|^Subcategorias de/, 'Mostra onde você gastou no mês escolhido, contra o mês anterior e a sua meta. Clique numa categoria para abrir as subcategorias; passe o mouse para ver os lançamentos.'],
  [/^Comparativo com/, 'Compara este mês com o anterior: o que subiu, o que caiu e quanto você pagou de juros.'],
  [/^Entradas e saídas mês a mês/, 'Os meses que já passaram mostram o que você lançou; os próximos mostram a previsão. Clique num mês para ver o Painel daquele mês.'],
  [/^Previsão de custos/, 'Sua previsão para os próximos meses: o que ainda vai entrar, as contas fixas, as faturas (já descontando o que você pagou), a média dos gastos do dia a dia e as compras que você aceitou no Buyer.'],
  [/^Juros: o que pagar/, 'Mostra quanto você pagou de juros e organiza o mês que vem: pague com dinheiro primeiro o que tem juros mais alto e deixe para financiar, se precisar, só o que tem o menor juro.'],
  [/^Orçamento de/, 'Compara o que você gastou em cada categoria com a meta que você definiu para o mês.'],
  [/^Limites de gasto/, 'Seus tetos por tipo de gasto (Uber, delivery, compras). Você recebe um aviso em 80% e em 100%.'],
  [/^Reserva de emergência/, 'Quanto você já guardou para imprevistos, contra a sua meta.'],
  [/^Cadastro$/, 'Aqui você registra tudo o que entra e sai, as transferências entre contas e os pagamentos de fatura. Todas as outras telas partem daqui.'],
  [/^Novo lançamento/, 'Lance uma entrada, uma saída ou uma transferência. Transferência de uma conta para um cartão é pagamento de fatura: baixa a fatura e o saldo da conta.'],
  [/^Saldo das suas contas/, 'O saldo de cada conta hoje: o valor que você informou mais tudo o que entrou e saiu depois.'],
  [/^Buyer$/, 'Aqui você planeja as compras: o Buyer encaixa seus desejos no seu limite mensal, escolhe cartão, parcelas e dia, e mostra seu saldo com e sem cada compra.'],
  [/^Vencimentos dos próximos/, 'As faturas e contas que vencem nos próximos 10 dias, já descontando o que você pagou.'],
  [/^Quero comprar/, 'Inclua um desejo com o preço que você viu. Ao salvar, o Buyer já calcula em que mês ele cabe no seu limite e em quantas parcelas, e põe no calendário.'],
  [/^Lista de desejos/, 'Cada item mostra o plano, como pagar, as ofertas encontradas e quanto você economiza.'],
  [/^Investimentos$/, 'Aqui você vê quanto tem investido, quanto rende, se está aportando o planejado e onde colocar o próximo aporte.'],
  [/^Meta de aporte x feito/, 'Compara o aporte que você planejou com o que você registrou em cada mês.'],
  [/^Onde investir o aporte/, 'Sugere onde colocar o aporte deste mês para chegar mais perto da carteira ideal do seu perfil.'],
  [/^Crescimento da carteira/, 'Mostra como a sua carteira (ou um ativo) cresceu e até onde pode chegar com os aportes.'],
  [/^Análise do Assessor/, 'Um resumo do que está bom e do que vale ajustar nos seus investimentos.'],
  [/^Alocação atual/, 'Como o seu dinheiro investido está dividido, contra o modelo do seu perfil.'],
  [/^Metas e objetivos/, 'Seus objetivos com valor e prazo, quanto cada um recebe do aporte e se vai chegar a tempo.'],
  [/^Agente investidor/, 'Converse sobre investimentos: peça simulações, compare carteiras e tire dúvidas.'],
  [/^Saldo final projetado/, 'Aqui você vê quanto deve sobrar nas suas contas no fim de cada mês: o saldo de hoje, mais o que entra, menos contas, faturas, gastos do dia a dia, compras aceitas e aporte.'],
  [/^Mês a mês$/, 'Os números por trás do gráfico. Passe o mouse em cada valor para ver o que compõe.'],
  [/^Total gasto em cada cartão/, 'A fatura de cada cartão neste mês e no próximo, quanto você já pagou e quanto falta.'],
  [/^Compras parceladas/, 'Cada compra parcelada, quantas parcelas já foram e quanto ainda falta pagar.'],
  [/^Parcelas por mês em cada cartão/, 'Quanto de parcelas cai em cada fatura nos próximos 12 meses. É isso que o Buyer usa para ver quando abre espaço no seu limite.'],
  [/^Cashback por cartão/, 'Quanto cada cartão devolve em cashback pelas suas compras.'],
  [/^Carteira de investimentos/, 'Seus investimentos e quanto cada um rende por mês.'],
  [/^Rendimentos recebidos/, 'Os rendimentos e cashbacks que você lançou como entrada.'],
  [/^Registrar aporte/, 'Registre quanto você investiu no mês: o sistema divide entre a reserva e as metas.'],
  [/^Metas de investimento/, 'Quanto de cada aporte vai para cada meta.'],
  [/^Histórico de aportes/, 'Todos os aportes que você já registrou.'],
  [/^Aprovar lançamentos importados/, 'Revise o que veio do extrato antes de entrar no sistema.'],
  [/^Alertas de orçamento/, 'Os avisos de orçamento que já foram gerados para você.'],
  [/^Caixa de saída/, 'Os e-mails de aviso que seriam enviados para você.']
];
function descreverCards(raiz) {
  raiz.querySelectorAll('h2').forEach(h => {
    if (h.closest('.agente-topo') || h.dataset.desc) return;
    const txt = h.textContent.trim(), d = DESCRICOES.find(x => x[0].test(txt));
    if (!d) return;
    h.dataset.desc = '1';
    const pai = h.parentElement;
    if (pai.classList.contains('titulo-pag')) {
      const p = pai.querySelector('p');
      if (p) { p.textContent = d[1]; return; }
      const n = document.createElement('p'); n.className = 'desc2 desc2-pag'; n.textContent = d[1]; pai.after(n); return;
    }
    const n = document.createElement('p'); n.className = 'desc2'; n.textContent = d[1];
    if (pai.classList.contains('linha')) pai.after(n); else h.after(n);
  });
}
const DICAS_KPI = [
  [/^Entradas( em)?/, 'Tudo o que entrou no mês (salário, rendimentos, reembolsos).'],
  [/^Saídas/, 'Tudo o que você gastou no mês, à vista e no cartão (pela data da compra). Transferências e pagamentos de fatura não contam.'],
  [/^Previsto até o fim do mês/, 'O que você já gastou + fixos que ainda vão cair + o que falta da média de gastos variáveis.'],
  [/^Fixos do mês/, 'Contas que se repetem todo mês. Elas são lançadas sozinhas no dia de cada uma.'],
  [/^Parcelas em aberto/, 'Quanto ainda falta pagar de todas as compras parceladas.'],
  [/^Reserva para compras/, 'Dinheiro separado só para a lista de desejos.'],
  [/^Gasto em .* até hoje/, 'Saídas do mês até hoje, contra a média dos 3 meses anteriores.'],
  [/^Nos cartões em/, 'Quanto das saídas deste mês foi no cartão.'],
  [/^Orçamento de compras/, 'Quanto do seu limite mensal de parcelas e compras ainda está livre neste mês.'],
  [/^Lista de desejos/, 'Soma do preço esperado de tudo o que está na lista.'],
  [/^Patrimônio investido/, 'Soma do saldo atual dos seus investimentos.'],
  [/^Rendimento estimado/, 'Quanto a carteira deve render por mês pelas taxas que você informou.']
];
function dicasKpi(raiz) {
  raiz.querySelectorAll('.kpi').forEach(k => {
    if (k.hasAttribute('data-tip')) return;
    const rot = k.querySelector('.rot'); if (!rot) return;
    const t = rot.textContent.trim(), d = DICAS_KPI.find(x => x[0].test(t));
    if (d) k.setAttribute('data-tip', t + '\n' + d[1]);
  });
}

const renderR2 = render;
render = function () {
  invalidar();
  esconderTip();
  renderR2();
  try { enriquecerTela(); } catch (e) { console.error(e); }
};
/* ===== Versão 01, rodada 3 (03/12/2026): data futura nas projeções de investimento,
   caixa "Outras formas de investir" e alternativas aos seus investimentos ===== */

// ------------------------------------------------------------ aportes com data futura
/** Aportes agendados: transferências com data futura de uma conta para uma conta de investimento. */
function aportesAgendados(m) {
  const hj = diaChave(HOJE);
  return db.Lancamentos.filter(l => {
    if (l['Tipo'] !== 'Transferência' || dataK(l['Data']) <= hj || mesDe(l['Data']) !== m) return false;
    const para = contaPorNome(l['Destino']), de = contaPorNome(l['Conta/Cartão']);
    return para && para['Tipo'] === 'Investimento' && de && de['Tipo'] !== 'Investimento';
  });
}
var graficoAportes = function () {
  const meta = Number(db.cfg.aporte_mensal) || 0;
  const meses = []; for (let i = -5; i <= 3; i++) meses.push(somarMeses(MES, i));
  const feito = m => arred2(db.Aporte_Reserva.filter(a => mesDe(a['Mês']) === m).reduce((s, a) => s + Number(a['Aporte']), 0));
  const agend = m => somaV(aportesAgendados(m));
  const dados = meses.map(m => ({ m, feito: feito(m), agend: agend(m), fut: m > MES }));
  const w = 620, h = 180, mg = { e: 50, d: 8, t: 14, b: 34 };
  const max = Math.max(meta, ...dados.map(d => d.feito + d.agend), 100) * 1.1;
  const y = v => mg.t + (1 - v / max) * (h - mg.t - mg.b), bw = (w - mg.e - mg.d) / meses.length;
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="Aporte por mês contra a meta">
    <defs><pattern id="hach-ap" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="var(--primaria)" opacity=".25"/><line x1="0" y1="0" x2="0" y2="6" stroke="var(--primaria)" stroke-width="3"/></pattern></defs>
    ${[0, max / 2].map(t => `<line x1="${mg.e}" x2="${w - mg.d}" y1="${y(t)}" y2="${y(t)}" stroke="var(--borda)"/><text x="${mg.e - 6}" y="${y(t) + 4}" text-anchor="end">${t >= 1000 ? (t / 1000).toFixed(1).replace('.', ',') + ' mil' : Math.round(t)}</text>`).join('')}
    ${dados.map((d, i) => {
      const x = mg.e + i * bw + bw * 0.22, wd = bw * 0.56, v = d.feito + d.agend;
      const tip = rotuloMes(d.m) + (d.fut ? ' (futuro)' : '') + '\nRegistrado: ' + brl(d.feito) + '\nAgendado com data futura: ' + brl(d.agend) + (meta ? '\nMeta: ' + brl(meta) : '') + aportesAgendados(d.m).map(l => '\n• ' + l['Descrição'] + ' → ' + l['Destino'] + ' (' + dataBR(l['Data']) + '): ' + brl(l['Valor'])).join('');
      return `<g data-tip="${esc(tip)}"><rect x="${x - 4}" y="${mg.t}" width="${wd + 8}" height="${h - mg.t - mg.b}" fill="transparent"/>
        ${d.feito ? `<rect x="${x}" width="${wd}" y="${y(d.feito)}" height="${Math.max(1, y(0) - y(d.feito))}" rx="4" fill="${meta && d.feito >= meta ? 'var(--ok)' : '#f9ab00'}"/>` : ''}
        ${d.agend ? `<rect x="${x}" width="${wd}" y="${y(v)}" height="${Math.max(1, y(d.feito) - y(v))}" rx="4" fill="url(#hach-ap)" stroke="var(--primaria)"/>` : ''}
        ${!v ? `<rect x="${x}" width="${wd}" y="${y(0) - 2}" height="2" fill="var(--borda)"/>` : ''}
        <text x="${mg.e + i * bw + bw / 2}" y="${h - 18}" text-anchor="middle" class="${d.m === MES ? 'forte' : ''}">${nomeMesCurto(d.m)}</text>${d.fut ? `<text x="${mg.e + i * bw + bw / 2}" y="${h - 5}" text-anchor="middle">futuro</text>` : ''}</g>`;
    }).join('')}
    ${meta ? `<line x1="${mg.e}" x2="${w - mg.d}" y1="${y(meta)}" y2="${y(meta)}" stroke="var(--primaria)" stroke-width="2" stroke-dasharray="6 4"/><text x="${w - mg.d}" y="${y(meta) - 5}" text-anchor="end" style="fill:var(--primaria)">meta ${brl(meta)}</text>` : ''}
  </svg>
  <div class="legenda"><span><i style="background:var(--ok)"></i>Bateu a meta</span><span><i style="background:#f9ab00"></i>Abaixo da meta</span><span><i style="background:repeating-linear-gradient(45deg,var(--primaria) 0 3px,transparent 3px 6px);border:1px solid var(--primaria)"></i>Agendado (data futura)</span></div>`;
};

// projeção da carteira: aportes agendados acima da meta entram no crescimento
const projetarR3 = projetar;
projetar = function (pv, aporte, meses, taxa, vol) {
  const extra = proximosMeses(somarMeses(MES, 1), Math.min(meses, 24)).reduce((s, m) => s + Math.max(0, somaV(aportesAgendados(m)) - (Number(db.cfg.aporte_mensal) || 0)), 0);
  return projetarR3(pv + (aporte === Number(db.cfg.aporte_mensal) ? extra : 0), aporte, meses, taxa, vol);
};

// ------------------------------------------------------------ 5ª caixa: outras formas de investir
const IPCA_EST = 4.5;
function ipcaAA() { return Number(db.cfg.ipca_aa) || IPCA_EST; }
const OUTROS_INVEST = [
  { id: 'cons-imovel', nome: 'Consórcio de imóvel', tags: ['casa'], prazo: 'longo', risco: 2, liq: 'baixa', ir: 'não rende juros',
    oque: 'Você paga parcelas sem juros (só taxa de administração, ~15% a 22% no total) e recebe uma carta de crédito por sorteio ou lance.',
    bom: 'Disciplina para comprar imóvel sem juros de financiamento; dá para usar o FGTS no lance.', cuidado: 'Não sabe quando será contemplada; a carta é corrigida (INCC), não rende.', chaves: /im[oó]vel|casa|apartamento|terreno|cons[oó]rcio/ },
  { id: 'carta-contemplada', nome: 'Carta de crédito contemplada', tags: ['casa'], prazo: 'medio', risco: 3, liq: 'baixa', ir: 'ágio pode ter IR',
    oque: 'Uma cota de consórcio já sorteada, comprada de outra pessoa com ágio. Você usa o crédito na hora e assume as parcelas que faltam.',
    bom: 'Crédito imediato sem esperar sorteio; pode sair mais barato que financiamento.', cuidado: 'Só compre por administradora autorizada pelo Banco Central e com transferência formal; golpes são comuns.', chaves: /im[oó]vel|casa|carro|ve[ií]culo/ },
  { id: 'cons-auto', nome: 'Consórcio de veículo', tags: ['bens'], prazo: 'medio', risco: 2, liq: 'baixa', ir: 'não rende juros',
    oque: 'Igual ao de imóvel, para carro ou moto, com prazos de 50 a 80 meses.', bom: 'Troca de carro planejada sem juros.', cuidado: 'Taxa de administração de 12% a 18%; se precisar antes, o lance pesa.', chaves: /carro|moto|ve[ií]culo/ },
  { id: 'dolar', nome: 'Dólar e exterior (IVVB11, WRLD11, conta global)', tags: ['protecao', 'viagem'], prazo: 'longo', risco: 3, liq: 'alta', ir: '15% sobre o ganho',
    oque: 'ETFs na B3 que seguem bolsas de fora (IVVB11 = S&P 500 em reais) ou uma conta global em dólar.', bom: 'Protege quando o real perde valor e diversifica fora do Brasil.', cuidado: 'Oscila com a bolsa americana e com o câmbio.', chaves: /viagem|interc[aâ]mbio|exterior|d[oó]lar/ },
  { id: 'ouro', nome: 'Ouro (GOLD11)', tags: ['protecao'], prazo: 'longo', risco: 3, liq: 'alta', ir: '15% sobre o ganho',
    oque: 'ETF que segue o preço do ouro em reais.', bom: 'Costuma subir em crises; 3% a 5% da carteira já protege.', cuidado: 'Não paga renda; pode ficar anos de lado.', chaves: /prote|crise/ },
  { id: 'previdencia', nome: 'Previdência PGBL ou VGBL', tags: ['aposentadoria', 'isento'], prazo: 'longo', risco: 2, liq: 'média', ir: 'tabela regressiva até 10%',
    oque: 'Fundo de longo prazo. O PGBL deduz até 12% da renda bruta no IR (declaração completa).', bom: 'Benefício fiscal e sucessão sem inventário.', cuidado: 'Escolha taxa de administração abaixo de 1% a.a. e sem taxa de carregamento.', chaves: /aposent|futuro|velhice/ },
  { id: 'renda-mais', nome: 'Tesouro Renda+ e Educa+', tags: ['aposentadoria'], prazo: 'longo', risco: 2, liq: 'média', ir: 'regressivo',
    oque: 'Títulos do governo que pagam uma renda mensal corrigida pela inflação a partir de uma data (aposentadoria ou faculdade).', bom: 'Investimento mínimo baixo, protege da inflação.', cuidado: 'Se vender antes, o preço oscila.', chaves: /aposent|faculdade|educa|filho/ },
  { id: 'incentivados', nome: 'Debêntures incentivadas, CRI e CRA', tags: ['isento'], prazo: 'longo', risco: 3, liq: 'baixa', ir: 'isentos de IR',
    oque: 'Títulos de empresas (infraestrutura, imobiliário, agro) que pagam IPCA + 6% a 8% sem IR.', bom: 'Rendem mais que o Tesouro, sem imposto.', cuidado: 'Não têm FGC: escolha emissores grandes e espalhe.', chaves: /renda|longo/ },
  { id: 'lci', nome: 'LCI e LCA', tags: ['isento', 'casa'], prazo: 'curto', risco: 1, liq: 'média', ir: 'isentos de IR',
    oque: 'Títulos de bancos ligados a imóveis e agro, com FGC até R$ 250 mil.', bom: 'Sem IR: 92% do CDI equivale a ~108% de um CDB.', cuidado: 'Carência mínima de 90 dias.', chaves: /entrada|curto|reserva/ },
  { id: 'fii', nome: 'Fundos imobiliários (FIIs)', tags: ['casa', 'renda'], prazo: 'longo', risco: 3, liq: 'alta', ir: 'rendimentos isentos',
    oque: 'Cotas de prédios, galpões e títulos imobiliários que pagam renda todo mês.', bom: 'Renda mensal isenta; jeito simples de ter "imóvel" com pouco dinheiro.', cuidado: 'Cotas oscilam; espalhe em 5 ou mais fundos ou use um ETF (XFIX11).', chaves: /renda|im[oó]vel|aluguel/ },
  { id: 'cripto', nome: 'Cripto (ETF HASH11, QBTC11)', tags: ['protecao'], prazo: 'longo', risco: 5, liq: 'alta', ir: '15% sobre o ganho',
    oque: 'ETFs na B3 de bitcoin e outras criptomoedas.', bom: 'Potencial alto em fatia pequena.', cuidado: 'Muito volátil: no máximo 3% a 5% da carteira.', chaves: /^$/ }
];
const FILTROS_OUTROS = [['todos', 'Para você'], ['casa', 'Casa e imóvel'], ['protecao', 'Proteção e dólar'], ['aposentadoria', 'Aposentadoria'], ['isento', 'Sem IR'], ['bens', 'Carro e bens']];
let outrosFiltro = 'todos';
let simCons = null;

function pesoPerfil() { const p = (db.cfg.plano_aceito && db.cfg.plano_aceito.perfil) || db.cfg.perfil_investidor || 'Moderado'; return MODELOS[p] ? p : 'Moderado'; }

/** Ordena as opções pelo que combina com as suas metas e com o que falta na carteira. Sempre 4 ou 5. */
function outrasOpcoes() {
  let metas = [];
  try { metas = analisarMetas(); } catch (e) { metas = []; }
  const cart = carteiraAtual();
  const intl = cart.pesos.intl || 0, temCons = (db.Carteira || []).some(a => /cons[oó]rcio/i.test(a['Ativo'] + ' ' + a['Tipo']));
  const perfil = pesoPerfil();
  return OUTROS_INVEST.map(o => {
    const motivos = [];
    let pts = 0;
    metas.forEach(a => { const t = normalizarTexto(a.m['Meta'] + ' ' + (a.m['Objetivo'] || '')); if (o.chaves.test(t)) { pts += 3; motivos.push('combina com a meta "' + a.m['Meta'] + '"' + (a.meses ? ' (' + a.meses + ' meses)' : '')); } });
    if (o.id === 'dolar' && intl < 10) { pts += 3; motivos.push('você tem só ' + Math.round(intl) + '% fora do Brasil; o modelo ' + FEM[perfil] + ' pede ' + (MODELOS[perfil].intl || 0) + '%'); }
    if (o.id === 'ouro' && perfil !== 'Conservador') { pts += 1; motivos.push('protege em crises'); }
    if (o.id === 'cons-imovel' && temCons) { pts -= 2; motivos.push('você já tem consórcio'); }
    if (o.id === 'cripto') pts += perfil === 'Arrojado' ? 1 : -3;
    if (o.id === 'previdencia' && Number(db.cfg.aporte_mensal) >= 1000) { pts += 1; motivos.push('com aporte de ' + brl(db.cfg.aporte_mensal) + ', o PGBL pode reduzir seu IR'); }
    if (o.id === 'incentivados' && (cart.pesos.ipca || 0) >= 20) { pts += 1; motivos.push('alternativa ao Tesouro IPCA+ que você já tem, sem IR'); }
    if (o.id === 'lci') { pts += 1; motivos.push('bom para dinheiro de entrada ou de curto prazo'); }
    if (o.id === 'fii' && (cart.pesos.fii || 0) < (MODELOS[perfil].fii || 0)) { pts += 1; motivos.push('você tem ' + Math.round(cart.pesos.fii || 0) + '% em FIIs; o modelo pede ' + MODELOS[perfil].fii + '%'); }
    return Object.assign({ pts, motivos }, o);
  }).filter(o => outrosFiltro === 'todos' || o.tags.indexOf(outrosFiltro) >= 0).sort((a, b) => b.pts - a.pts).slice(0, 5);
}

/** Consórcio x financiamento x juntar o dinheiro. */
function simularConsorcio(s) {
  const carta = Number(s.carta) || 0, n = Math.max(12, Number(s.prazo) || 180), adm = (Number(s.adm) || 0) / 100;
  const parcela = carta * (1 + adm) / n;
  const iFin = Math.pow(1 + (Number(s.jurosFin) || 11.5) / 100, 1 / 12) - 1;
  const pmtFin = carta * 0.8 * iFin / (1 - Math.pow(1 + iFin, -n));
  const custoFin = pmtFin * n + carta * 0.2;
  const iInv = taxaMes((Number(db.cfg.cdi_aa) || 13) * 0.85);
  let mesesJuntar = null;
  if (parcela > 0) { let v = 0; for (let k = 1; k <= 600; k++) { v = v * (1 + iInv) + parcela; if (v >= carta) { mesesJuntar = k; break; } } }
  return { carta, n, parcela: arred2(parcela), custoCons: arred2(parcela * n), pmtFin: arred2(pmtFin), custoFin: arred2(custoFin), mesesJuntar };
}
function htmlSimCons() {
  const r = simularConsorcio(simCons);
  return `<div class="sim-res"><span data-tip="Consórcio\nParcela = (carta + taxa de administração) ÷ meses. Sem juros, mas a carta é corrigida pelo INCC/IPCA."><b>Consórcio</b> ${brl(r.parcela)}/mês · total ${brl(r.custoCons)}</span>
    <span data-tip="Financiamento\n80% financiado a ${String(simCons.jurosFin).replace('.', ',')}% a.a. (tabela Price) + 20% de entrada."><b>Financiamento</b> ${brl(r.pmtFin)}/mês · total ${brl(r.custoFin)}</span>
    <span data-tip="Juntar e comprar à vista\nInvestindo a mesma parcela do consórcio a ~85% do CDI líquido."><b>Investir a parcela</b> ${r.mesesJuntar ? 'junta a carta em ' + r.mesesJuntar + ' meses (' + (r.mesesJuntar / 12).toFixed(1).replace('.', ',') + ' anos)' : 'não junta no prazo'}</span>
    <span class="nota">${r.custoCons < r.custoFin ? 'O consórcio custa ' + brl(r.custoFin - r.custoCons) + ' a menos que financiar, mas você não escolhe quando recebe. ' : ''}${r.mesesJuntar && r.mesesJuntar < r.n ? 'Investindo a parcela você chega antes do fim do consórcio: vale se não tiver pressa.' : 'Para usar logo, um lance ou uma carta contemplada adianta.'}</span></div>`;
}

function htmlOutrasFormas() {
  let metas = [];
  try { metas = analisarMetas(); } catch (e) { metas = []; }
  if (!simCons) {
    const im = metas.find(a => /im[oó]vel|casa|apart/i.test(a.m['Meta'] + ' ' + (a.m['Objetivo'] || '')));
    simCons = { carta: im ? Math.max(0, im.alvo - im.pv) || im.alvo : 200000, prazo: im && im.meses ? Math.max(60, Math.min(220, im.meses * 2)) : 180, adm: 18, jurosFin: 11.5 };
  }
  const lista = outrasOpcoes();
  const cart = carteiraAtual(), perfil = pesoPerfil();
  const risco = n => '●'.repeat(n) + '○'.repeat(5 - n);
  return `<div class="card secao" id="card-outros"><h2>Outras formas de investir e diversificar</h2>
    <div class="linha" style="margin:-2px 0 10px;gap:6px">${FILTROS_OUTROS.map(([id, n]) => `<button type="button" class="btn ${outrosFiltro === id ? '' : 'sec'} peq" data-ofil="${id}">${n}</button>`).join('')}</div>
    <div class="outros-grade">${lista.map(o => `<div class="outro" data-tip="${esc(o.nome + '\nPrazo: ' + ({ curto: 'curto (até 2 anos)', medio: 'médio (2 a 5 anos)', longo: 'longo (5+ anos)' }[o.prazo]) + '\nRisco: ' + o.risco + ' de 5 · Liquidez: ' + o.liq + '\nImposto: ' + o.ir)}">
        <div class="linha" style="justify-content:space-between;gap:6px"><b>${esc(o.nome)}</b><span class="risco" aria-label="risco ${o.risco} de 5">${risco(o.risco)}</span></div>
        <p>${esc(o.oque)}</p>
        <p class="nota"><b class="pos">Bom:</b> ${esc(o.bom)}<br><b class="neg">Cuidado:</b> ${esc(o.cuidado)}</p>
        ${o.motivos.length ? `<p class="motivo">Para você: ${esc(o.motivos.slice(0, 2).join('; '))}.</p>` : ''}
        <button class="btn sec peq" data-oconv="${esc(o.id)}">Conversar sobre</button>
      </div>`).join('')}</div>
    <details class="secao" ${outrosFiltro === 'casa' ? 'open' : ''}><summary><b>Simular consórcio x financiamento x juntar</b></summary>
      <div class="form-mini sim-cons">
        <div><label>Valor da carta (R$)</label><input id="sc-carta" inputmode="decimal" value="${String(Math.round(simCons.carta))}"></div>
        <div><label>Prazo (meses)</label><input id="sc-prazo" inputmode="numeric" value="${simCons.prazo}"></div>
        <div><label>Taxa de administração total (%)</label><input id="sc-adm" inputmode="decimal" value="${String(simCons.adm).replace('.', ',')}"></div>
        <div><label>Juros do financiamento (% a.a.)</label><input id="sc-fin" inputmode="decimal" value="${String(simCons.jurosFin).replace('.', ',')}"></div>
      </div>
      <div id="sc-res">${htmlSimCons()}</div>
    </details>
    <p class="nota">Sugestões gerais pelo seu perfil (${FEM[perfil]}), pelas suas metas e pelo que falta na carteira (${cart.nClasses} classe(s) com 5% ou mais). Não são recomendação de um produto específico: compare taxas e confira se a instituição é autorizada pelo Banco Central ou pela CVM.</p>
  </div>`;
}

// ------------------------------------------------------------ alternativas aos seus investimentos
/** Referências de mercado por classe (estimativas em % a.a.; isentos convertidos para o equivalente bruto). */
function catalogoClasse(classe) {
  const cdi = Number(db.cfg.cdi_aa) || 13, ipca = ipcaAA();
  const brutoIsento = t => arred2(t / 0.85);
  const ip = r => arred2((1 + ipca / 100) * (1 + r / 100) * 100 - 100);
  const C = {
    liquidez: [['Tesouro Selic', cdi, 'liquidez diária, risco do governo'], ['CDB liquidez diária 102% CDI', cdi * 1.02, 'FGC, bancos digitais'], ['Fundo DI taxa zero', cdi * 0.99, 'liquidez em D+0 ou D+1'], ['LCI com liquidez após 90 dias 93% CDI', brutoIsento(cdi * 0.93), 'isenta de IR (equivalente bruto)'], ['CDB 105% CDI liquidez 30 dias', cdi * 1.05, 'banco médio, FGC']],
    credito: [['CDB banco médio 115% CDI (2 anos)', cdi * 1.15, 'FGC até R$ 250 mil'], ['LCI 95% CDI (2 anos)', brutoIsento(cdi * 0.95), 'isenta de IR'], ['LCA 96% CDI', brutoIsento(cdi * 0.96), 'isenta de IR'], ['CDB IPCA+ 7%', ip(7), 'FGC, prazo longo'], ['CRA isento IPCA+ 6,5%', brutoIsento(ip(6.5)), 'sem FGC, isento']],
    ipca: [['Tesouro IPCA+ 2035', ip(6.6), 'risco do governo'], ['Tesouro IPCA+ com juros 2040', ip(6.7), 'paga cupom semestral'], ['Debênture incentivada IPCA+ 7%', brutoIsento(ip(7)), 'isenta, sem FGC'], ['CRI IPCA+ 7,5%', brutoIsento(ip(7.5)), 'isento, sem FGC'], ['Tesouro Renda+ 2045', ip(6.5), 'renda mensal na aposentadoria']],
    pre: [['Tesouro Prefixado 2029', cdi + 0.8, 'trava a taxa'], ['CDB prefixado 3 anos', cdi + 1.5, 'FGC'], ['LCI prefixada', brutoIsento(cdi - 0.8), 'isenta'], ['Tesouro Prefixado com juros 2035', cdi + 1, 'cupom semestral']],
    multi: [['Multimercado macro (taxa < 2%)', cdi * 1.05, 'gestão ativa'], ['Previdência multimercado PGBL', cdi * 1.02, 'dedução no IR'], ['Fundo de crédito privado', cdi * 1.12, 'mais retorno que o CDI'], ['Fundo de infraestrutura (FI-Infra)', brutoIsento(ip(6)), 'isento, cotas na bolsa']],
    fii: [['FII de papel (CRI)', 12.5, 'renda alta, isenta'], ['FII de logística', 10.5, 'galpões, valorização'], ['ETF de FIIs XFIX11', 11, 'diversificado'], ['FII de shoppings', 10, 'renda + valorização'], ['Fiagro', 13, 'renda isenta, agro']],
    acoes: [['ETF Ibovespa BOVA11', 15, 'as maiores empresas'], ['ETF dividendos DIVO11', 15.5, 'boas pagadoras'], ['ETF small caps SMAL11', 17, 'mais risco e potencial'], ['Ações de bancos e energia', 16, 'dividendos altos'], ['Fundo de ações (taxa < 2%)', 15, 'gestão ativa']],
    intl: [['IVVB11 (S&P 500)', 13, 'EUA em reais'], ['WRLD11 (mundo)', 12, 'vários países'], ['NASD11 (Nasdaq)', 14, 'tecnologia'], ['BDRs de empresas globais', 13, 'ações de fora na B3'], ['Conta global + ETF em dólar', 12.5, 'investe direto lá fora']],
    cripto: [['HASH11 (cesta de cripto)', 18, 'muito volátil'], ['QBTC11 (bitcoin)', 18, 'muito volátil'], ['ETH em ETF', 18, 'muito volátil'], ['Cesta cripto 50/50 BTC-ETH', 18, 'muito volátil']]
  };
  return (C[classe] || C.credito).map(([nome, taxa, nota]) => ({ nome, taxa: arred2(taxa), nota }));
}
let altSel = null;   // nome do ativo comparado, ou '__plano' para a carteira aprovada
function htmlAlternativas() {
  const cart = carteiraAtual(), Cl = classesInvest(), perfil = pesoPerfil();
  const ativos = cart.ativos;
  if (altSel === null) altSel = ativos.length ? ativos[0].a['Ativo'] : '__plano';
  let corpo = '';
  if (altSel === '__plano') {
    const alvo = MODELOS[perfil];
    const faltas = Object.keys(alvo).map(k => ({ k, alvo: alvo[k], atual: cart.pesos[k] || 0 })).sort((a, b) => (b.alvo - b.atual) - (a.alvo - a.atual)).slice(0, 5);
    corpo = `<p class="nota" style="margin-top:0">Pela carteira ${FEM[perfil]}${db.cfg.plano_aceito ? ' que você aprovou' : ' do seu perfil'}: as classes mais abaixo do alvo e a melhor opção de cada uma.</p>
      <div class="alt-lista">${faltas.map(f => { const top = catalogoClasse(f.k).sort((a, b) => b.taxa - a.taxa)[0]; return `<div class="alt" data-tip="${esc(Cl[f.k].nome + '\nAlvo ' + f.alvo + '% · hoje ' + Math.round(f.atual) + '%\nOutras opções: ' + catalogoClasse(f.k).map(x => x.nome).join(', '))}"><span class="bolinha" style="background:${Cl[f.k].cor}"></span><span class="desc"><b>${esc(top.nome)}</b> <span class="nota">${esc(Cl[f.k].nome)} · alvo ${f.alvo}%, hoje ${Math.round(f.atual)}% · ${esc(top.nota)}</span></span><b>~${String(top.taxa).replace('.', ',')}% a.a.</b></div>`; }).join('')}</div>`;
  } else {
    const x = ativos.find(a => a.a['Ativo'] === altSel) || ativos[0];
    const meu = x.taxa;
    const lista = catalogoClasse(x.classe).sort((a, b) => b.taxa - a.taxa).slice(0, 5);
    corpo = `<p class="nota" style="margin-top:0"><b>${esc(x.a['Ativo'])}</b> (${esc(Cl[x.classe].nome)}) rende ~${String(arred2(meu)).replace('.', ',')}% a.a. sobre ${brl(x.saldo)}. Opções parecidas, da que rende mais para a que rende menos:</p>
      <div class="alt-lista">${lista.map(o => { const dif = o.taxa - meu, ganho = arred2(x.saldo * dif / 100); return `<div class="alt ${dif > 0.05 ? 'melhor' : ''}" data-tip="${esc(o.nome + '\n' + o.nota + '\n' + (dif > 0.05 ? 'Rende ~' + brl(ganho) + ' a mais por ano sobre o seu saldo.' : 'Rende parecido ou menos que o seu.') + '\nTaxas de referência estimadas; confira a oferta antes.')}"><span class="desc"><b>${esc(o.nome)}</b> <span class="nota">${esc(o.nota)}</span></span><span class="r"><b>~${String(o.taxa).replace('.', ',')}% a.a.</b><span class="nota ${dif > 0.05 ? 'pos' : ''}">${dif > 0.05 ? '+' + brl(ganho) + '/ano' : 'parecido'}</span></span></div>`; }).join('')}</div>`;
  }
  return `<div class="card secao" id="card-alt"><h2>Investimentos parecidos com os seus, que rendem mais</h2>
    <div class="linha" style="gap:6px;margin-bottom:8px">${ativos.map(a => `<button type="button" class="btn ${altSel === a.a['Ativo'] ? '' : 'sec'} peq" data-alt="${esc(a.a['Ativo'])}">${esc(a.a['Ativo'])}</button>`).join('')}<button type="button" class="btn ${altSel === '__plano' ? '' : 'sec'} peq" data-alt="__plano">Pela carteira aprovada</button></div>
    ${corpo}
    <p class="nota">Taxas de referência estimadas com CDI de ${db.cfg.cdi_aa || 13}% e IPCA de ${String(ipcaAA()).replace('.', ',')}% ao ano; títulos isentos aparecem no equivalente bruto. Mais rendimento costuma vir com mais risco ou menos liquidez: veja o detalhe passando o mouse.</p>
  </div>`;
}

const htmlCrescimentoR3 = htmlCrescimento;
htmlCrescimento = function () { return htmlOutrasFormas() + htmlAlternativas() + htmlCrescimentoR3(); };

DESCRICOES.push(
  [/^Outras formas de investir/, 'Opções além da sua carteira para diversificar e chegar às metas: consórcio, carta contemplada, dólar, ouro, previdência e títulos sem IR. As primeiras são as que mais combinam com você.'],
  [/^Investimentos parecidos/, 'Escolha um investimento seu e veja 4 ou 5 opções da mesma classe que podem render mais, ou veja a melhor opção para cada classe que falta na carteira aprovada.']
);
(function () { const d = DESCRICOES.find(x => x[0].test('Meta de aporte x feito')); if (d) d[1] = 'Compara o aporte que você planejou com o que registrou em cada mês, e mostra os aportes já agendados com data futura.'; })();

document.addEventListener('click', e => {
  if (abaAtual !== 'investir') return;
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.ofil) { outrosFiltro = t.dataset.ofil; render(); const c = document.getElementById('card-outros'); if (c) c.scrollIntoView({ block: 'nearest' }); }
  else if (t.dataset.alt) { altSel = t.dataset.alt; render(); const c = document.getElementById('card-alt'); if (c) c.scrollIntoView({ block: 'nearest' }); }
  else if (t.dataset.oconv) {
    const o = OUTROS_INVEST.find(x => x.id === t.dataset.oconv);
    if (!o) return;
    db.ChatInvest.push({ role: 'assistant', text: `Vamos falar de **${o.nome}**. ${o.oque} **Bom:** ${o.bom} **Cuidado:** ${o.cuidado} Me diga para qual meta seria e quanto pensa em colocar por mês, que eu comparo com a sua carteira.`, em: diaChave(HOJE) });
    guardar(); render(); const ch = document.getElementById('card-chat'); if (ch) ch.scrollIntoView({ block: 'start' }); rolarChat();
  }
});
document.addEventListener('input', e => {
  const id = e.target.id;
  if (abaAtual !== 'investir' || !simCons || !/^sc-/.test(id)) return;
  const v = parseValorBR(e.target.value);
  if (isNaN(v) || v < 0) return;
  simCons[{ 'sc-carta': 'carta', 'sc-prazo': 'prazo', 'sc-adm': 'adm', 'sc-fin': 'jurosFin' }[id]] = v;
  const r = document.getElementById('sc-res'); if (r) r.innerHTML = htmlSimCons();
});

/* ===== Rodada 4 (2026-12-03): importar extrato e fatura, conferir saldo ===== */

const migrarR4 = migrar;
migrar = function () {
  migrarR4();
  ['Sazonais', 'RegrasCategoria', 'Conferencias'].forEach(k => { if (!Array.isArray(db[k])) db[k] = []; });
  if (db.cfg.ipca_aa === undefined || db.cfg.ipca_aa === '') db.cfg.ipca_aa = 4.5;
};

// ------------------------------------------------------------ 1 IMPORTAR EXTRATO E FATURA
const PALAVRAS_VAZIAS = new Set(['compra', 'compras', 'pix', 'pag', 'pagto', 'pgto', 'pagamento', 'cartao', 'debito', 'credito', 'transf', 'transferencia', 'ted', 'doc', 'enviado', 'enviada', 'recebido', 'recebida',
  'no', 'na', 'de', 'do', 'da', 'dos', 'das', 'em', 'com', 'para', 'parc', 'parcela', 'br', 'sao', 'paulo', 'sp', 'rj', 'bh', 'ltda', 'me', 'sa', 'eireli', 'www', 'com', 'int', 'internacional', 'nacional', 'loja', 'online', 'app', 'deb', 'aut', 'automatico']);
function palavrasDesc(desc) {
  return normalizarTexto(desc).replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(w => w.length >= 2 && !/^\d+$/.test(w) && !PALAVRAS_VAZIAS.has(w));
}
function chaveDesc(desc) { return palavrasDesc(desc).slice(0, 2).join(' '); }
function descParecida(a, b) {
  const pa = palavrasDesc(a), pb = palavrasDesc(b);
  if (!pa.length || !pb.length) return normalizarTexto(a) === normalizarTexto(b);
  return pa[0] === pb[0] || pa.some(w => w.length >= 4 && pb.indexOf(w) >= 0);
}

/** Palavras que indicam a categoria. [expressão, categoria, subcategoria, tipo] */
const PALAVRAS_CATEGORIA = [
  [/\b(salario|folha|pagto salario|proventos)\b/, 'Salário', '', 'Entrada'],
  [/\b(rendimento|rend pago|juros sobre|dividendo|jcp)\b/, 'Rendimentos', '', 'Entrada'],
  [/cashback/, 'Cashback', '', 'Entrada'],
  [/\b(netflix|spotify|disney|hbo|max\.com|prime video|amazon prime|youtube|apple\.com|icloud|google one|globoplay|deezer|chatgpt|openai|anthropic|claude\.ai|microsoft|adobe|paramount|crunchyroll)\b/, 'Assinaturas', '', 'Saída'],
  [/\b(supermerc\w*|mercado(?! livre| pago|livre|pago)|carrefour|pao de acucar|assai|atacadao|hortifruti\w*|sacolao|feira|zona sul|st marche|oba hortifruti|dia brasil|extra hiper|savegnago|mambo|natural da terra)\b/, 'Alimentação', 'Mercado', 'Saída'],
  [/\b(padaria|panificadora\w*|acougue|emporio)\b/, 'Alimentação', 'Outros', 'Saída'],
  [/\b(ifood|rappi|restaurante|lanchonete|pizzaria\w*|burger|mcdonald|mc donald|starbucks|outback|sushi|churrascaria|bar e|boteco|cafeteria\w*|coco bambu|madero|habibs|subway|ze delivery)\b/, 'Lazer', 'Alimentação fora', 'Saída'],
  [/\b(cinema|ingresso|sympla|eventim|teatro|show|parque)\b/, 'Lazer', 'Saídas', 'Saída'],
  [/\b(uber|99 ?app|99 ?pop|99 ?taxi|cabify|taxi|indriver)\b/, 'Transporte', 'Uber', 'Saída'],
  [/\b(posto|shell|ipiranga|petrobras|br mania|combust\w*|estacion\w*|sem parar|veloe|conectcar|metro|bilhete unico|pedagio|cptm|zul digital)\b/, 'Transporte', 'Outros', 'Saída'],
  [/\b(farmacia\w*|drogaria\w*|droga raia|drogasil|pague menos|pacheco|panvel|drogao)\b/, 'Saúde', 'Remédios', 'Saída'],
  [/\b(hospital|clinica|laborat\w*|medic\w*|dentist\w*|odonto\w*|unimed|amil|sulamerica|bradesco saude|fleury|dasa|psicolog\w*|fisioterap\w*)\b/, 'Saúde', 'Médicos', 'Saída'],
  [/\b(academia|smart ?fit|bluefit|gympass|wellhub|crossfit|pilates|totalpass)\b/, 'Saúde', 'Esporte', 'Saída'],
  [/\b(aluguel)\b/, 'Moradia', 'Aluguel', 'Saída'],
  [/\b(condominio)\b/, 'Moradia', 'Condomínio', 'Saída'],
  [/\b(enel|light|sabesp|cedae|comgas|naturgy|eletropaulo|cemig|copel|celesc|vivo|claro|tim|oi fibra|net servicos|internet|energia|agua e esgoto)\b/, 'Moradia', 'Contas de casa', 'Saída'],
  [/\b(petz|cobasi|petlove|veterinari\w*|pet shop|petshop|racao)\b/, 'Pipa', '', 'Saída'],
  [/\b(escola\w*|colegio\w*|faculdade\w*|universidade\w*|usp|curso|udemy|alura|coursera|livraria|saraiva)\b/, 'Educação', '', 'Saída'],
  [/\b(iptu|ipva|darf|receita federal|detran|licenciamento|gps inss|das simples)\b/, 'Impostos', '', 'Saída'],
  [/\b(amazon|mercado ?livre|mercadolivre|magalu|magazine luiza|shopee|shein|aliexpress|americanas|renner|riachuelo|c&a|cea |zara|centauro|netshoes|leroy|tok ?stok|casas bahia|ponto frio|kabum|fast shop|hering|sephora|boticario|natura)\b/, 'Compras', '', 'Saída']
];

function categoriaValida(cat, tipo) {
  return db.Categorias.some(c => c['Categoria'] === cat && ehSim(c['Ativa']) && (!tipo || c['Tipo'] === tipo));
}
function subValida(cat, sub) {
  if (!sub) return '';
  const m = mapaSubcategorias(db.Categorias)[cat] || [];
  return m.indexOf(sub) >= 0 ? sub : '';
}

/** Sugere categoria: primeiro as suas regras, depois o seu histórico, depois palavras conhecidas. */
function categorizar(desc, tipo) {
  const n = normalizarTexto(desc), ch = chaveDesc(desc);
  const regra = db.RegrasCategoria.filter(r => r.padrao && n.indexOf(r.padrao) >= 0 && (!r.tipo || r.tipo === tipo)).sort((a, b) => b.padrao.length - a.padrao.length)[0];
  if (regra && categoriaValida(regra.cat, tipo)) return { cat: regra.cat, sub: subValida(regra.cat, regra.sub), cc: regra.cc || '', fonte: 'sua regra "' + regra.padrao + '"' };
  if (ch) {
    for (let i = db.Lancamentos.length - 1; i >= 0; i--) {
      const l = db.Lancamentos[i];
      if (l['Tipo'] !== tipo || !l['Categoria'] || chaveDesc(l['Descrição']) !== ch) continue;
      if (categoriaValida(l['Categoria'], tipo)) return { cat: l['Categoria'], sub: l['Subcategoria'] || '', cc: l['Centro de custo'] || '', fonte: 'igual a "' + l['Descrição'] + '"' };
    }
  }
  const pw = PALAVRAS_CATEGORIA.find(p => p[3] === tipo && p[0].test(n) && categoriaValida(p[1], tipo));
  if (pw) {
    const cc = (db.Categorias.find(c => c['Categoria'] === pw[1]) || {})['Centro de custo'] || '';
    return { cat: pw[1], sub: subValida(pw[1], pw[2]), cc, fonte: 'palavra conhecida' };
  }
  if (tipo === 'Entrada' && categoriaValida('Outras entradas', 'Entrada')) return { cat: 'Outras entradas', sub: '', cc: '', fonte: 'entrada sem regra' };
  return { cat: '', sub: '', cc: '', fonte: '' };
}

// números e datas do jeito que os bancos exportam
function numeroBanco(v) {
  let s = String(v === undefined || v === null ? '' : v).replace(/R\$|\s| /gi, '');
  if (!s) return NaN;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (/-$/.test(s)) { neg = true; s = s.slice(0, -1); }
  if (/^-/.test(s)) { neg = !neg; s = s.slice(1); }
  if (/^\+/.test(s)) s = s.slice(1);
  const ul = Math.max(s.lastIndexOf(','), s.lastIndexOf('.'));
  if (ul >= 0) {
    const dec = s.slice(ul + 1), sep = s[ul];
    const ehDecimal = sep === ',' || dec.length !== 3 || (s.match(/\./g) || []).length === 1 && s.indexOf(',') < 0 && dec.length !== 3;
    s = ehDecimal ? s.slice(0, ul).replace(/[.,]/g, '') + '.' + dec : s.replace(/[.,]/g, '');
  }
  if (!/^\d+(\.\d+)?$/.test(s)) return NaN;
  return (neg ? -1 : 1) * Number(s);
}
const MESES_ABREV = { jan: 1, fev: 2, feb: 2, mar: 3, abr: 4, apr: 4, mai: 5, may: 5, jun: 6, jul: 7, ago: 8, aug: 8, set: 9, sep: 9, out: 10, oct: 10, nov: 11, dez: 12, dec: 12 };
function dataBanco(v) {
  const s = String(v || '').trim();
  let m = s.match(/^(\d{4})(\d{2})(\d{2})/);                       // OFX 20261203...
  if (m && !/[-/]/.test(s.slice(0, 8))) return new Date(+m[1], +m[2] - 1, +m[3]);
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?/);
  if (m) return anoProvavel(+m[1], +m[2], m[3]);
  m = normalizarTexto(s).match(/^(\d{1,2})\s*(?:de\s*)?([a-z]{3})[a-z]*\.?(?:\s*(?:de\s*)?(\d{2,4}))?/);
  if (m && MESES_ABREV[m[2]]) return anoProvavel(+m[1], MESES_ABREV[m[2]], m[3]);
  return null;
}
function anoProvavel(d, me, a) {
  let ano = a ? (+a < 100 ? 2000 + +a : +a) : HOJE.getFullYear();
  if (!a && new Date(ano, me - 1, d) > addDias(hoje0(), 45)) ano--;      // sem ano: um mês muito à frente é do ano passado
  const dt = new Date(ano, me - 1, d);
  return dt.getMonth() === me - 1 && d >= 1 ? dt : null;
}

/** Parcela no fim da descrição: "LOJA 03/10", "PARC 3 DE 10", "Parcela 3/10". */
function parcelaDaDesc(desc) {
  const m = String(desc).match(/(?:parc(?:ela)?\.?\s*)?\b(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})\s*$/i) || String(desc).match(/parc(?:ela)?\.?\s*(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})/i);
  if (!m) return null;
  const k = +m[1], n = +m[2];
  return k >= 1 && n >= 2 && k <= n && n <= 48 ? { k, n } : null;
}

function lerOFX(txt) {
  const linhas = [];
  const cartao = /CREDITCARDMSGSRSV1|CCSTMTRS/i.test(txt);
  txt.split(/<STMTTRN>/i).slice(1).forEach(bl => {
    const campo = n => { const m = bl.match(new RegExp('<' + n + '>([^<\\r\\n]*)', 'i')); return m ? m[1].trim() : ''; };
    const data = dataBanco(campo('DTPOSTED')), valor = numeroBanco(campo('TRNAMT').replace(/,(?=\d{2}$)/, '.'));
    const desc = [campo('NAME'), campo('MEMO')].filter((x, i, a) => x && a.indexOf(x) === i).join(' - ');
    if (data && isFinite(valor) && valor !== 0) linhas.push({ data, desc: desc || 'Sem descrição', valor, id: campo('FITID') });
  });
  return { linhas, cartao, formato: 'OFX' };
}

function separarCSV(linha, sep) {
  const r = []; let cur = '', q = false;
  for (let i = 0; i < linha.length; i++) {
    const ch = linha[i];
    if (q) { if (ch === '"') { if (linha[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === sep) { r.push(cur); cur = ''; }
    else cur += ch;
  }
  r.push(cur);
  return r.map(x => x.trim());
}
function lerCSV(txt) {
  const ls = txt.split(/\r?\n/).filter(l => l.trim());
  if (ls.length < 2) return null;
  const amostra = ls.slice(0, 5).join('\n');
  const sep = [';', '\t', ','].map(s => [s, (amostra.match(new RegExp(s === '\t' ? '\t' : '\\' + s, 'g')) || []).length]).sort((a, b) => b[1] - a[1])[0][0];
  // acha o cabeçalho: a primeira linha (até a 10ª) que tem data e valor
  let ini = -1, col = null;
  for (let i = 0; i < Math.min(10, ls.length); i++) {
    const h = separarCSV(ls[i], sep).map(normalizarTexto);
    const ach = re => h.findIndex(x => re.test(x));
    const c = { data: ach(/^data|^date|^dt\b/), desc: ach(/descri|historico|title|titulo|estabelecimento|lancamento$|^memo|detalhe|identifica/), valor: ach(/^valor|amount|^value|quantia|valor \(r\$\)|^r\$/),
      cred: ach(/^credito|^entrada|^credit/), deb: ach(/^debito|^saida|^debit/), dc: ach(/^(d\/c|tipo|natureza)$/) };
    if (c.data >= 0 && (c.valor >= 0 || c.cred >= 0 || c.deb >= 0)) {
      if (c.desc < 0 || c.desc === c.data || c.desc === c.valor) c.desc = h.findIndex((x, j) => j !== c.data && j !== c.valor && j !== c.cred && j !== c.deb && j !== c.dc && x);
      ini = i; col = c; break;
    }
  }
  if (!col) return null;
  const linhas = [];
  ls.slice(ini + 1).forEach(l => {
    const v = separarCSV(l, sep);
    const data = dataBanco(v[col.data]);
    if (!data) return;
    let valor = col.valor >= 0 ? numeroBanco(v[col.valor]) : NaN;
    if (!isFinite(valor)) { const cr = numeroBanco(v[col.cred]), db_ = numeroBanco(v[col.deb]); valor = isFinite(cr) && cr ? Math.abs(cr) : isFinite(db_) && db_ ? -Math.abs(db_) : NaN; }
    if (!isFinite(valor) || valor === 0) return;
    if (col.dc >= 0 && /^(d|debito|saida)/i.test(normalizarTexto(v[col.dc]))) valor = -Math.abs(valor);
    const desc = (col.desc >= 0 ? v[col.desc] : '') || v.filter((x, j) => j !== col.data && j !== col.valor && x && !isFinite(numeroBanco(x))).join(' ');
    if (/^saldo\b|saldo anterior|saldo do dia|^total\b/i.test(normalizarTexto(desc))) return;
    linhas.push({ data, desc: desc || 'Sem descrição', valor });
  });
  return { linhas, cartao: false, formato: 'CSV' };
}

/** Texto copiado de um PDF de extrato ou fatura: uma transação por linha. */
function lerTexto(txt) {
  const linhas = [];
  const reValor = /(-\s?)?(R\$\s?)?(-\s?)?(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2})\s*(-|D|C)?\s*$/;
  txt.split(/\r?\n/).forEach(l => {
    const s = l.trim().replace(/\s+/g, ' ');
    const md = s.match(/^(\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?|\d{1,2} ?(?:de )?[A-Za-zçÇ]{3}[a-zç]*\.?(?: ?(?:de )?\d{4})?)\s+(.+)$/);
    if (!md) return;
    const data = dataBanco(md[1]);
    const mv = md[2].match(reValor);
    if (!data || !mv) return;
    let valor = numeroBanco(mv[4]);
    if (mv[1] || mv[3] || mv[5] === '-' || mv[5] === 'D') valor = -valor;
    const desc = md[2].slice(0, mv.index).trim().replace(/\s+-$/, '');
    if (!desc || /^saldo\b|saldo anterior|^total\b|pagamento minimo|limite/i.test(normalizarTexto(desc))) return;
    linhas.push({ data, desc, valor, sinalExplicito: !!(mv[1] || mv[3] || mv[5]) });
  });
  return { linhas, cartao: false, formato: 'texto' };
}

function lerArquivoBanco(txt) {
  if (/<STMTTRN>/i.test(txt)) return lerOFX(txt);
  return lerCSV(txt) || lerTexto(txt);
}

const RE_PAG_FATURA = /pagamento (de |da )?fatura|pagto fatura|pag fatura|pgto fatura|fatura (do )?cartao|pagamento recebido|pagamento efetuado|pagamento em|pagamento cartao|pag boleto cartao/;
const RE_APLICA = /\b(aplicacao|aplic\w*|invest\w*|cdb|lci|lca|tesouro|corretora|previdencia)\b/;
const RE_RESGATE = /\b(resgate|resg)\b/;
const RE_ESTORNO = /estorno|reembolso|devolucao|credito de|cancelamento/;

/**
 * Transforma as linhas lidas em lançamentos para aprovar.
 * Na conta: negativo é saída, positivo é entrada. No cartão: as compras são o sinal da maioria.
 */
function prepararImportacao(lido, alvo, mesFat, origem) {
  const ehCart = ehCartao(alvo), cartao = db.Cartoes.find(c => c['Cartão'] === alvo);
  const contaInv = db.Contas.find(c => ehSim(c['Ativa']) && c['Tipo'] === 'Investimento');
  const pos = lido.linhas.filter(l => l.valor > 0).length;
  const compraPositiva = ehCart && pos >= lido.linhas.length / 2;
  const lote = 'L' + Date.now().toString(36);
  const out = [];
  lido.linhas.forEach((l, i) => {
    const n = normalizarTexto(l.desc);
    let tipo, valor = arred2(Math.abs(l.valor)), conta = alvo, destino = '', obs = '', parcela = '', mf = '', acao = 'aprovar';
    if (ehCart) {
      const compra = compraPositiva ? l.valor > 0 : l.valor < 0;
      if (!compra && RE_PAG_FATURA.test(n)) { tipo = 'Transferência'; obs = 'Pagamento da fatura: lance na conta de onde saiu o dinheiro (transferência para o cartão).'; acao = 'descartar'; }
      else if (!compra) { tipo = 'Saída'; valor = -valor; obs = 'Estorno ou crédito na fatura: entra negativo e abate a fatura.'; }
      else tipo = 'Saída';
      const p = parcelaDaDesc(l.desc);
      if (p) parcela = p.k + ' de ' + p.n;
      mf = mesFat || mesFaturaCartao(l.data, cartao);
    } else {
      tipo = l.valor < 0 ? 'Saída' : 'Entrada';
      const outra = db.Contas.concat(db.Cartoes.map(k => ({ 'Conta': k['Cartão'], cartao: true }))).find(c => c['Conta'] !== alvo && normalizarTexto(c['Conta']).length >= 2 && new RegExp('\\b' + normalizarTexto(c['Conta']).replace(/[^a-z0-9 ]/g, '') + '\\b').test(n));
      if (tipo === 'Saída' && RE_PAG_FATURA.test(n)) {
        const k = db.Cartoes.find(c => n.indexOf(normalizarTexto(c['Cartão'])) >= 0) || (cartoesAtivos().length === 1 ? cartoesAtivos()[0] : null);
        tipo = 'Transferência'; destino = k ? k['Cartão'] : ''; obs = k ? 'Pagamento de fatura do ' + k['Cartão'] + '.' : 'Pagamento de fatura: escolha o cartão em "Para".';
      } else if (tipo === 'Saída' && contaInv && RE_APLICA.test(n) && !RE_RESGATE.test(n)) { tipo = 'Transferência'; destino = contaInv['Conta']; obs = 'Aplicação: vai para ' + contaInv['Conta'] + '.'; }
      else if (tipo === 'Entrada' && contaInv && RE_RESGATE.test(n)) { tipo = 'Transferência'; conta = contaInv['Conta']; destino = alvo; obs = 'Resgate: volta de ' + contaInv['Conta'] + '.'; }
      else if (outra && /\b(ted|doc|pix|transf|transferencia)\b/.test(n) && !outra.cartao) {
        tipo = 'Transferência';
        if (l.valor < 0) destino = outra['Conta']; else { conta = outra['Conta']; destino = alvo; }
        obs = 'Transferência entre as suas contas.';
      }
    }
    const sug = tipo === 'Transferência' ? { cat: '', sub: '', cc: '', fonte: '' } : categorizar(l.desc, tipo === 'Saída' ? 'Saída' : 'Entrada');
    out.push({ 'ID': lote + '-' + i, 'Data': diaChave(l.data), 'Descrição': String(l.desc).slice(0, 120), 'Valor': valor, 'Tipo': tipo, 'Categoria': sug.cat, 'Subcategoria': sug.sub, 'Centro de custo': sug.cc,
      'Conta/Cartão': conta, 'Origem': origem, 'Status': 'Pendente', 'Observação': obs, 'Importado em': diaChave(HOJE),
      'Destino': destino, 'Mês fatura': mf, 'Parcela': parcela, 'Sugestão': sug.cat ? sug.cat + '|' + (sug.sub || '') : '', 'Como': sug.fonte, 'Ação': acao, 'Lote': lote });
  });
  return out;
}

/** Já existe? Igual (descarta sozinho) ou parecido (deixa para você decidir). */
function somarMesesData(d, k) {
  const y = d.getFullYear() + Math.floor((d.getMonth() + k) / 12), m = ((d.getMonth() + k) % 12 + 12) % 12;
  return new Date(y, m, Math.min(d.getDate(), diasNoMes(y, m + 1)));
}
function procurarDuplicado(s, ignorar) {
  const v = Number(s['Valor']), d = parseData(s['Data']);
  const cand = db.Lancamentos.filter(l => Math.abs((Number(l['Valor']) || 0) - v) < 0.011 && !(ignorar && String(l['ID']).indexOf(ignorar) === 0));
  if (s['Tipo'] === 'Transferência') {
    const t = cand.find(l => l['Tipo'] === 'Transferência' && l['Conta/Cartão'] === s['Conta/Cartão'] && (l['Destino'] || '') === (s['Destino'] || '') && Math.abs(difDias(parseData(l['Data']), d)) <= 2);
    return t ? { exato: true, l: t } : null;
  }
  if (ehCartao(s['Conta/Cartão'])) {
    const mf = mesDe(s['Mês fatura']);
    const mesmo = cand.filter(l => l['Conta/Cartão'] === s['Conta/Cartão'] && l['Tipo'] === s['Tipo'] && mesDe(l['Mês fatura']) === mf);
    const e = mesmo.find(l => descParecida(l['Descrição'], s['Descrição']));
    if (e) return { exato: true, l: e };
    const p = mesmo.find(l => Math.abs(difDias(parseData(l['Data']), d)) <= 1);
    return p ? { exato: false, l: p } : null;
  }
  const mesmo = cand.filter(l => l['Conta/Cartão'] === s['Conta/Cartão'] && l['Tipo'] === s['Tipo']);
  const e = mesmo.find(l => Math.abs(difDias(parseData(l['Data']), d)) <= 3 && (descParecida(l['Descrição'], s['Descrição']) || difDias(parseData(l['Data']), d) === 0));
  if (e) return { exato: true, l: e };
  const p = mesmo.find(l => Math.abs(difDias(parseData(l['Data']), d)) <= 6);
  return p ? { exato: false, l: p } : null;
}

marcarDuplicados = function () {
  const vistos = new Set();
  db.Import_Staging.filter(l => l['Status'] === 'Pendente').forEach(s => {
    const k = [s['Data'], s['Valor'], normalizarTexto(s['Descrição']), s['Conta/Cartão'], s['Parcela'] || ''].join('|');
    if (vistos.has(k) && !s['Lote']) { s['Status'] = 'Duplicado'; s['Observação'] = 'Repetido no mesmo arquivo'; return; }
    vistos.add(k);
    const d = procurarDuplicado(s);
    if (d && d.exato) { s['Status'] = 'Duplicado'; s['Observação'] = 'Já existe: ' + d.l['Descrição'] + ' em ' + dataBR(d.l['Data']); }
    else if (d) { s['Ação'] = 'descartar'; s['Observação'] = 'Parece já lançado: ' + d.l['Descrição'] + ' em ' + dataBR(d.l['Data']) + '. Confira antes de aprovar.'; }
  });
};

let impMsg = null;
async function textoDoArquivo(f) {
  const buf = await f.arrayBuffer();
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { return new TextDecoder('iso-8859-1').decode(buf); }
}
async function importarExtrato() {
  const alvo = (document.getElementById('imp-alvo') || {}).value;
  const fat = (document.getElementById('imp-fat') || {}).value || '';
  const arq = document.getElementById('imp-arq'), txtEl = document.getElementById('imp-txt');
  if (!alvo) { impMsg = { ok: false, t: 'Escolha a conta ou o cartão do extrato.' }; render(); return; }
  let txt = txtEl ? txtEl.value.trim() : '', origem = 'texto colado';
  if (arq && arq.files && arq.files[0]) {
    if (/\.pdf$/i.test(arq.files[0].name)) { impMsg = { ok: false, t: 'PDF não dá para ler direto aqui. Abra o PDF, selecione as linhas das compras, copie e cole na caixa de texto. Ou baixe o extrato em OFX ou CSV no app do banco.' }; render(); return; }
    txt = await textoDoArquivo(arq.files[0]); origem = arq.files[0].name;
  }
  if (!txt) { impMsg = { ok: false, t: 'Escolha um arquivo (OFX ou CSV) ou cole o texto do extrato.' }; render(); return; }
  const lido = lerArquivoBanco(txt);
  if (!lido || !lido.linhas.length) { impMsg = { ok: false, t: 'Não achei transações. O arquivo precisa ter data, descrição e valor em cada linha.' }; render(); return; }
  if (lido.cartao && !ehCartao(alvo)) { impMsg = { ok: false, t: 'Esse arquivo é de cartão de crédito. Escolha o cartão na lista.' }; render(); return; }
  const novos = prepararImportacao(lido, alvo, ehCartao(alvo) ? fat : '', lido.formato + ': ' + origem);
  db.Import_Staging.push(...novos);
  marcarDuplicados();
  const pend = novos.filter(s => s['Status'] === 'Pendente'), dup = novos.length - pend.length, semCat = pend.filter(s => s['Tipo'] !== 'Transferência' && !s['Categoria']).length;
  guardar();
  impMsg = { ok: true, t: `Li ${novos.length} transação(ões) (${lido.formato}). ${dup ? dup + ' já estavam lançadas e foram descartadas. ' : ''}${pend.length - semCat} com categoria sugerida${semCat ? ', ' + semCat + ' sem categoria (escolha abaixo)' : ''}. Confira e clique em Processar.` };
  render();
}

function mesFaturaPadrao(nome) {
  const k = db.Cartoes.find(c => c['Cartão'] === nome);
  return k && Number(k['Dia fechamento']) ? somarMeses(mesFaturaCartao(hoje0(), k), -1) : MES;
}

/** Pendentes que vieram de antes (sem a leitura nova): dou categoria e acho pagamentos de fatura. */
function melhorarPendentes() {
  db.Import_Staging.filter(s => s['Status'] === 'Pendente' && !s['Lote'] && !s._r4).forEach(s => {
    s._r4 = true;
    const n = normalizarTexto(s['Descrição']);
    if (s['Tipo'] === 'Saída' && !ehCartao(s['Conta/Cartão']) && RE_PAG_FATURA.test(n)) {
      const k = db.Cartoes.find(c => n.indexOf(normalizarTexto(c['Cartão'])) >= 0);
      s['Tipo'] = 'Transferência'; s['Destino'] = k ? k['Cartão'] : ''; s['Categoria'] = s['Subcategoria'] = '';
      s['Observação'] = 'Pagamento de fatura' + (k ? ' do ' + k['Cartão'] : '') + ': entra como transferência.';
      return;
    }
    if (!s['Categoria'] && s['Tipo'] !== 'Transferência') {
      const c = categorizar(s['Descrição'], s['Tipo'] === 'Entrada' ? 'Entrada' : 'Saída');
      if (c.cat) { s['Categoria'] = c.cat; s['Subcategoria'] = c.sub; if (!s['Centro de custo']) s['Centro de custo'] = c.cc; s['Como'] = c.fonte; s['Sugestão'] = c.cat + '|' + c.sub; }
    }
  });
}

telaImportacao = function () {
  melhorarPendentes();
  const op = opcoes();
  const pend = db.Import_Staging.filter(l => l['Status'] === 'Pendente');
  const outros = db.Import_Staging.filter(l => l['Status'] !== 'Pendente').slice(-60).reverse();
  const sel = (cls, lista, v, vazio) => `<select class="${cls}"><option value="">${vazio || '—'}</option>${lista.map(o => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
  const alvoSel = impAlvo || (op.contas[0] || '');
  const ehC = ehCartao(alvoSel);
  const mesesFat = [-2, -1, 0, 1].map(k => somarMeses(MES, k));
  const fatPad = ehC ? mesFaturaPadrao(alvoSel) : '';
  const linha = p => {
    const cats = p['Tipo'] === 'Transferência' ? [] : categoriasDoTipo(p['Tipo'] === 'Entrada' ? 'Entrada' : 'Saída');
    const mudouSug = p['Sugestão'] && p['Categoria'] && p['Sugestão'].split('|')[0] !== p['Categoria'];
    return `<tr data-id="${esc(p['ID'])}" class="${p['Ação'] === 'descartar' ? 'imp-desc' : ''}">
      <td><select class="acao"><option value="aprovar" ${p['Ação'] !== 'descartar' ? 'selected' : ''}>Aprovar</option><option value="descartar" ${p['Ação'] === 'descartar' ? 'selected' : ''}>Descartar</option><option value="">Deixar</option></select></td>
      <td>${dataBR(p['Data'])}</td>
      <td>${esc(p['Descrição'])}${p['Parcela'] ? ` <span class="pill">${esc(p['Parcela'])}</span>` : ''}${p['Observação'] ? `<div class="nota">${esc(p['Observação'])}</div>` : ''}</td>
      <td class="r ${Number(p['Valor']) < 0 ? 'pos' : ''}">${brl(p['Valor'])}</td>
      <td><select class="tipo">${['Saída', 'Entrada', 'Transferência'].map(t => `<option ${t === p['Tipo'] ? 'selected' : ''}>${t}</option>`).join('')}</select></td>
      <td>${esc(p['Conta/Cartão'])}${p['Mês fatura'] ? `<div class="nota">fatura ${rotuloMes(mesDe(p['Mês fatura']))}</div>` : ''}</td>
      <td>${p['Tipo'] === 'Transferência' ? sel('dest', op.contasECartoes.filter(x => x !== p['Conta/Cartão']), p['Destino'], 'Para…') : '<input type="hidden" class="dest" value="">'}</td>
      <td>${p['Tipo'] === 'Transferência' ? '<input type="hidden" class="cat" value=""><span class="nota">não é gasto</span>' : sel('cat', cats, p['Categoria'])}${p['Como'] && !mudouSug ? `<div class="nota" title="${esc(p['Como'])}">✓ ${esc(p['Como'].length > 28 ? p['Como'].slice(0, 26) + '…' : p['Como'])}</div>` : ''}</td>
      <td>${p['Tipo'] === 'Transferência' ? '<input type="hidden" class="sub" value="">' : sel('sub', op.subcategoriasPor[p['Categoria']] || [], p['Subcategoria'])}</td>
      <td>${sel('cc', op.centros, p['Centro de custo'])}</td></tr>`;
  };
  const regras = db.RegrasCategoria.slice(-30).reverse();
  return `<div class="titulo-pag"><h2>Importação</h2><p>Traga o extrato da conta ou a fatura do cartão. Eu leio, dou a categoria e tiro o que já está lançado.</p></div>
  <div class="card" id="card-importar"><h2>Importar extrato ou fatura</h2>
    <div class="imp-grade">
      <div><label for="imp-alvo">De qual conta ou cartão?</label><select id="imp-alvo">${op.contas.length ? `<optgroup label="Contas">${op.contas.map(c => `<option ${c === alvoSel ? 'selected' : ''}>${esc(c)}</option>`).join('')}</optgroup>` : ''}${op.cartoes.length ? `<optgroup label="Cartões">${op.cartoes.map(c => `<option ${c === alvoSel ? 'selected' : ''}>${esc(c)}</option>`).join('')}</optgroup>` : ''}</select></div>
      ${ehC ? `<div><label for="imp-fat">Fatura que vence em</label><select id="imp-fat"><option value="">Calcular pela data de cada compra</option>${mesesFat.map(m => `<option value="${m}" ${m === fatPad ? 'selected' : ''}>${rotuloMes(m)}</option>`).join('')}</select></div>` : ''}
      <div><label for="imp-arq">Arquivo do banco (OFX ou CSV)</label><input type="file" id="imp-arq" accept=".ofx,.qfx,.csv,.txt,.pdf,text/csv,text/plain"></div>
    </div>
    <label for="imp-txt">Ou cole aqui as linhas do extrato (copiadas do PDF ou do app)</label>
    <textarea id="imp-txt" rows="4" placeholder="03/12 SUPERMERCADO EXTRA 245,90&#10;04/12 UBER *TRIP 23,50&#10;05/12 PIX RECEBIDO JOAO 300,00 C"></textarea>
    <div class="linha" style="margin-top:8px"><button class="btn" id="imp-ler">Ler e categorizar</button><span class="nota">OFX é o formato mais seguro (Itaú, Inter, Nubank, C6 e a maioria dos bancos exportam). No cartão, as parcelas "3/10" viram parcelas e eu crio as que faltam.</span></div>
    ${impMsg ? `<div class="msg ${impMsg.ok ? 'ok' : 'erro'}">${esc(impMsg.t)}</div>` : ''}
  </div>
  <div class="card secao"><h2>Aprovar lançamentos importados ${pend.length ? `<span class="pill aviso">${pend.length}</span>` : ''}</h2>
    ${pend.length ? `<div class="tabela"><table id="tab-imp">
      <tr><th>Ação</th><th>Data</th><th>Descrição</th><th class="r">Valor</th><th>Tipo</th><th>Conta/Cartão</th><th>Para</th><th>Categoria</th><th>Subcategoria</th><th>Centro de custo</th></tr>
      ${pend.map(linha).join('')}
    </table></div>
    <div class="linha" style="margin-top:10px"><button class="btn" id="processar">Processar</button><button class="btn sec peq" id="imp-descartar-todos">Descartar todos</button><span class="nota">Quando você troca a categoria, eu aprendo e uso da próxima vez.</span></div>` : '<p class="nota">Nada aguardando aprovação.</p>'}
    <div id="msg-imp"></div>
  </div>
  ${regras.length ? `<div class="card secao"><h2>Regras de categoria que aprendi</h2><div class="tabela"><table class="mini-tab"><tr><th>Quando a descrição tem</th><th>Categoria</th><th>Subcategoria</th><th></th></tr>
    ${regras.map(r => `<tr><td><b>${esc(r.padrao)}</b>${r.tipo ? ' <span class="nota">(' + esc(r.tipo) + ')</span>' : ''}</td><td>${esc(r.cat)}</td><td>${esc(r.sub || '')}</td><td><button class="btn sec peq" data-regra-del="${esc(r.padrao)}" title="Apagar regra">×</button></td></tr>`).join('')}
  </table></div></div>` : ''}
  ${outros.length ? `<details class="card secao"><summary><b>Já processados (${outros.length})</b></summary><div class="tabela"><table><tr><th>Data</th><th>Descrição</th><th class="r">Valor</th><th>Status</th><th>Observação</th></tr>
    ${outros.map(o => `<tr><td>${dataBR(o['Data'])}</td><td>${esc(o['Descrição'])}</td><td class="r">${brl(o['Valor'])}</td><td><span class="pill ${o['Status'] === 'Aprovado' ? 'ok' : o['Status'] === 'Duplicado' ? 'aviso' : 'erro'}">${o['Status']}</span></td><td class="nota">${esc(o['Observação'])}</td></tr>`).join('')}
  </table></div></details>` : ''}`;
};
let impAlvo = '';

function aprenderRegra(desc, tipo, cat, sub, cc) {
  const padrao = chaveDesc(desc);
  if (!padrao || padrao.length < 3 || !cat) return;
  const r = db.RegrasCategoria.find(x => x.padrao === padrao && (x.tipo || '') === tipo);
  if (r) Object.assign(r, { cat, sub, cc });
  else db.RegrasCategoria.push({ padrao, tipo, cat, sub, cc, criada: diaChave(HOJE) });
  db.RegrasCategoria = db.RegrasCategoria.slice(-300);
}

processarImportacao = function () {
  const op = opcoes();
  const erros = [];
  let ap = 0, desc = 0, dup = 0, aprendi = 0, criadas = 0;
  document.querySelectorAll('#tab-imp tr[data-id]').forEach(tr => {
    const l = db.Import_Staging.find(s => s['ID'] === tr.dataset.id);
    if (!l) return;
    const acao = tr.querySelector('.acao').value;
    if (!acao) return;
    if (acao === 'descartar') { l['Status'] = 'Descartado'; desc++; return; }
    const v = c => (tr.querySelector('.' + c) || {}).value || '';
    const obj = Object.assign({}, l, { 'Tipo': v('tipo') || l['Tipo'], 'Categoria': v('cat'), 'Subcategoria': v('sub'), 'Centro de custo': v('cc'), 'Destino': v('dest') });
    if (obj['Tipo'] === 'Transferência') {
      if (!obj['Destino'] || op.contasECartoes.indexOf(obj['Destino']) < 0) { erros.push('"' + obj['Descrição'] + '": escolha para onde foi a transferência.'); return; }
      obj['Categoria'] = obj['Subcategoria'] = '';
    } else if (op.categorias.indexOf(obj['Categoria']) < 0) { erros.push('"' + obj['Descrição'] + '": escolha uma categoria.'); return; }
    const ef = erroRegraFatura(obj['Descrição'], obj['Tipo']);
    if (ef) { erros.push('"' + obj['Descrição'] + '": ' + ef); return; }
    const d = procurarDuplicado(obj, l['Lote'] ? 'I' + l['Lote'] : '');
    if (d && d.exato) { l['Status'] = 'Duplicado'; l['Observação'] = 'Já existe: ' + d.l['Descrição'] + ' em ' + dataBR(d.l['Data']); dup++; return; }
    const cartao = db.Cartoes.find(c => c['Cartão'] === obj['Conta/Cartão']);
    const mf = cartao ? (obj['Mês fatura'] || mesFaturaCartao(parseData(obj['Data']), cartao)) : '';
    const novo = { 'ID': 'I' + obj['ID'], 'Data': obj['Data'], 'Descrição': obj['Descrição'], 'Valor': Number(obj['Valor']), 'Tipo': obj['Tipo'], 'Categoria': obj['Categoria'], 'Subcategoria': obj['Subcategoria'],
      'Centro de custo': obj['Centro de custo'], 'Conta/Cartão': obj['Conta/Cartão'], 'Parcela': obj['Parcela'] || '', 'Mês fatura': mf, 'Origem': 'Importado: ' + obj['Origem'], 'Criado em': diaChave(HOJE), _ts: agoraTs() };
    if (obj['Tipo'] === 'Transferência') novo['Destino'] = obj['Destino'];
    db.Lancamentos.push(novo);
    // parcelas que ainda vão vir: crio para a previsão (se ainda não existem)
    const pp = String(novo['Parcela']).split(' de ').map(Number);
    if (cartao && pp[1] > pp[0]) {
      for (let k = pp[0] + 1; k <= pp[1]; k++) {
        const fut = Object.assign({}, novo, { 'ID': novo['ID'] + '-p' + k, 'Parcela': k + ' de ' + pp[1], 'Mês fatura': somarMeses(mesDe(mf), k - pp[0]), 'Data': diaChave(somarMesesData(parseData(novo['Data']), k - pp[0])), 'Origem': 'Importado (parcela futura)' });
        if (!procurarDuplicado(fut, 'I' + l['Lote'])) { db.Lancamentos.push(fut); criadas++; }
      }
    }
    if (obj['Tipo'] !== 'Transferência') {
      const sug = (l['Sugestão'] || '').split('|');
      if (!l['Sugestão'] || sug[0] !== obj['Categoria'] || (obj['Subcategoria'] && sug[1] !== obj['Subcategoria'])) { aprenderRegra(obj['Descrição'], obj['Tipo'], obj['Categoria'], obj['Subcategoria'], obj['Centro de custo']); aprendi++; }
    }
    l['Status'] = 'Aprovado'; ap++;
  });
  if (ap) verificarAlertas();
  guardar(); render();
  const el = document.getElementById('msg-imp');
  if (el) el.innerHTML = `<div class="msg ${erros.length ? 'erro' : 'ok'}">${esc(ap + ' aprovado(s), ' + desc + ' descartado(s), ' + dup + ' duplicado(s) ignorado(s).' + (criadas ? ' Criei ' + criadas + ' parcela(s) futura(s).' : '') + (aprendi ? ' Aprendi ' + aprendi + ' regra(s) de categoria.' : ''))}${erros.map(e => '<br>' + esc(e)).join('')}</div>`;
};

document.addEventListener('click', e => {
  if (abaAtual !== 'importacao') return;
  const t = e.target.closest('button');
  if (!t) return;
  if (t.id === 'imp-ler') importarExtrato();
  else if (t.id === 'imp-descartar-todos') { if (!confirmar('Descartar todos os lançamentos aguardando aprovação?')) return; db.Import_Staging.forEach(s => { if (s['Status'] === 'Pendente') s['Status'] = 'Descartado'; }); guardar(); render(); }
  else if (t.dataset.regraDel) { db.RegrasCategoria = db.RegrasCategoria.filter(r => r.padrao !== t.dataset.regraDel); guardar(); render(); }
});
document.addEventListener('change', e => {
  if (abaAtual !== 'importacao') return;
  const t = e.target;
  if (t.id === 'imp-alvo') { impAlvo = t.value; const txt = (document.getElementById('imp-txt') || {}).value; render(); const n = document.getElementById('imp-txt'); if (n && txt) n.value = txt; return; }
  const tr = t.closest('#tab-imp tr[data-id]');
  if (!tr) return;
  const l = db.Import_Staging.find(s => s['ID'] === tr.dataset.id);
  if (!l) return;
  const g = c => (tr.querySelector('.' + c) || {}).value || '';
  // guarda o que você escolheu e redesenha a linha (tipo muda as listas)
  l['Ação'] = g('acao') || l['Ação'];
  if (t.classList.contains('tipo')) {
    l['Tipo'] = t.value;
    if (t.value === 'Transferência') { l['Categoria'] = l['Subcategoria'] = ''; }
    else { const s = categorizar(l['Descrição'], t.value); l['Categoria'] = s.cat; l['Subcategoria'] = s.sub; l['Como'] = s.fonte; l['Sugestão'] = s.cat ? s.cat + '|' + s.sub : ''; }
    guardar(); render(); return;
  }
  if (t.classList.contains('cat')) { l['Categoria'] = t.value; l['Subcategoria'] = ''; }
  if (t.classList.contains('sub')) l['Subcategoria'] = t.value;
  if (t.classList.contains('cc')) l['Centro de custo'] = t.value;
  if (t.classList.contains('dest')) l['Destino'] = t.value;
  if (t.classList.contains('cat')) {
    const sub = tr.querySelector('select.sub');
    if (sub) sub.innerHTML = '<option value="">—</option>' + (opcoes().subcategoriasPor[t.value] || []).map(o => `<option>${esc(o)}</option>`).join('');
  }
  tr.classList.toggle('imp-desc', l['Ação'] === 'descartar');
  guardar();
});

// ------------------------------------------------------------ 2 CONFERIR SALDO COM O BANCO
let confMsg = {};
function ultimaConferencia(conta) {
  for (let i = db.Conferencias.length - 1; i >= 0; i--) if (db.Conferencias[i]['Conta'] === conta) return db.Conferencias[i];
  return null;
}
/** O que pode explicar a diferença: fixos do mês ainda não lançados e lançamentos com data futura de valor parecido. */
function pistasDiferenca(conta, dif) {
  const alvo = Math.abs(dif), pistas = [];
  fixosDoMes(MES).filter(x => !x.lancado && x.f['Conta/Cartão'] === conta && Math.abs(x.valor - alvo) < 0.02).forEach(x => pistas.push('o fixo "' + x.f['Descrição'] + '" (' + brl(x.valor) + ', dia ' + x.dia + ') ainda não foi lançado'));
  db.Lancamentos.filter(l => l['Conta/Cartão'] === conta && dataK(l['Data']) > diaChave(HOJE) && Math.abs(Number(l['Valor']) - alvo) < 0.02).forEach(l => pistas.push('"' + l['Descrição'] + '" está lançado para ' + dataBR(l['Data'])));
  db.Lancamentos.filter(l => l['Conta/Cartão'] === conta && Math.abs(Number(l['Valor']) - alvo) < 0.02 && mesDe(l['Data']) === MES && dataK(l['Data']) <= diaChave(HOJE)).slice(0, 2).forEach(l => pistas.push('"' + l['Descrição'] + '" de ' + dataBR(l['Data']) + ' tem esse valor: pode estar duplicado ou com o tipo trocado'));
  return pistas.slice(0, 3);
}
function htmlConferir() {
  const contas = contasCaixa();
  if (!contas.length) return '';
  return `<div class="card secao" id="card-conferir"><h2>Conferir com o banco</h2>
    <div class="conf-lista">${contas.map((c, i) => {
      const nome = c['Conta'], calc = saldoConta(nome), u = ultimaConferencia(nome), m = confMsg[nome];
      return `<div class="conf-item" data-conta="${esc(nome)}">
        <div class="conf-cab"><b>${esc(nome)}</b><span class="nota">${u ? 'conferida em ' + dataBR(u['Data']) + (Math.abs(u['Diferença']) < 0.01 ? ' ✓' : ' (diferença ' + brl(u['Diferença']) + (u['Ajustado'] ? ', ajustada' : '') + ')') : 'nunca conferida'}</span></div>
        <div class="linha"><span>Sistema: <b>${brl(calc)}</b></span><input class="conf-banco" inputmode="decimal" placeholder="Saldo no banco" aria-label="Saldo no banco de ${esc(nome)}" value="${m && m.banco !== undefined ? String(m.banco).replace('.', ',') : ''}"><button class="btn peq" data-conf="conferir">Conferir</button></div>
        ${m ? `<div class="msg ${m.ok ? 'ok' : 'aviso'}">${m.texto}${m.dif ? `<div class="linha" style="margin-top:6px"><button class="btn peq" data-conf="ajustar">Ajustar o saldo para ${brl(m.banco)}</button><button class="btn sec peq" data-conf="cadastro">Vou lançar o que falta</button></div>` : ''}</div>` : ''}
      </div>`;
    }).join('')}</div>
    <p class="nota">Abra o app do banco, digite o saldo de hoje e clique em Conferir. Se bater, ótimo. Se não bater, eu mostro a diferença e o que pode explicar; ajustar faz o sistema recomeçar o cálculo a partir do saldo do banco.</p>
  </div>`;
}
const telaCadastroR4 = telaCadastro;
telaCadastro = function (c) {
  let h = telaCadastroR4(c);
  if (planAtual === 'Contas') h = h.replace('<div class="card secao">' + subabasCadastro(), htmlConferir() + '<div class="card secao">' + subabasCadastro());
  return h;
};
document.addEventListener('click', e => {
  const t = e.target.closest('[data-conf]');
  if (!t) return;
  const box = t.closest('.conf-item'), nome = box && box.dataset.conta;
  if (!nome) return;
  const calc = saldoConta(nome);
  if (t.dataset.conf === 'conferir') {
    const v = numeroBanco(box.querySelector('.conf-banco').value);
    if (!isFinite(v)) { avisoRapido('Digite o saldo que aparece no banco.'); return; }
    const dif = arred2(v - calc);
    const ok = Math.abs(dif) < 0.01;
    const pistas = ok ? [] : pistasDiferenca(nome, dif);
    confMsg[nome] = { banco: v, dif: ok ? 0 : dif, ok, texto: ok ? 'Bateu! O saldo do sistema é igual ao do banco.' : `O banco tem <b>${brl(Math.abs(dif))} ${dif > 0 ? 'a mais' : 'a menos'}</b> que o sistema. ${dif < 0 ? 'Talvez falte lançar uma saída.' : 'Talvez falte lançar uma entrada (ou uma saída foi lançada duas vezes).'}${pistas.length ? '<br>Pode ser: ' + pistas.map(esc).join('; ') + '.' : ''}` };
    db.Conferencias.push({ 'Conta': nome, 'Data': diaChave(HOJE), 'Calculado': calc, 'Banco': arred2(v), 'Diferença': dif, 'Ajustado': false });
    db.Conferencias = db.Conferencias.slice(-500);
    guardar(); render();
  } else if (t.dataset.conf === 'ajustar') {
    const m = confMsg[nome];
    if (!m) return;
    const c = contaPorNome(nome);
    c['Saldo atual'] = arred2(m.banco); c['Atualizado em'] = diaChave(HOJE); c._ts = agoraTs();
    const u = ultimaConferencia(nome); if (u) u['Ajustado'] = true;
    confMsg[nome] = { banco: m.banco, ok: true, dif: 0, texto: 'Pronto: o saldo de ' + esc(nome) + ' agora é ' + brl(m.banco) + ' e o cálculo recomeça de hoje.' };
    guardar(); render();
  } else if (t.dataset.conf === 'cadastro') { delete confMsg[nome]; planAtual = 'Lancamentos'; render(); window.scrollTo(0, 0); }
});

// atalho "contas" (usado pelos avisos) abre Cadastro › Contas
const irParaR4 = irPara;
irPara = function (aba) {
  if (aba === 'contas') { planAtual = 'Contas'; aba = 'cadastro'; abaAtual = 'cadastro'; fecharPainel(); render(); const c = document.getElementById('card-conferir'); if (c) c.scrollIntoView({ block: 'start' }); else window.scrollTo(0, 0); return; }
  if (aba === 'sazonais') { planAtual = 'Sazonais'; aba = 'cadastro'; }
  irParaR4(aba);
};

const gerarAvisosR4 = gerarAvisos;
gerarAvisos = function () {
  const av = gerarAvisosR4();
  if (HOJE.getDate() >= 5) {
    const falta = contasCaixa().filter(c => { const u = ultimaConferencia(c['Conta']); return !u || mesDe(u['Data']) !== MES; });
    if (falta.length) av.push({ id: 'conf|' + MES, tipo: 'saldo', titulo: 'Confira o saldo das contas', texto: falta.map(c => c['Conta']).join(', ') + ' ainda não foi(ram) conferida(s) em ' + rotuloMes(MES) + '. Leva 1 minuto.', aba: 'contas', nivel: 'info' });
  }
  return av;
};

// ------------------------------------------------------------ 3 PLANEJAMENTO ANUAL: GASTOS DO ANO (SAZONAIS)
FORMULARIOS.sazonais = {
  titulo: 'Gastos do ano', aba: 'Sazonais', modo: 'upsert', chave: 'Descrição',
  ajuda: 'Gastos que não são todo mês: IPVA, IPTU, matrícula, material escolar, seguro, presentes de Natal, férias. Em "Meses" use números: 1 (janeiro), 1,2,3 (três parcelas) ou 2-11 (fevereiro a novembro). O valor é o de cada mês.',
  campos: [
    { nome: 'Descrição', tipo: 'texto', obrigatorio: true },
    { nome: 'Categoria', tipo: 'lista', fonte: 'categorias', obrigatorio: true },
    { nome: 'Valor', tipo: 'moeda', obrigatorio: true, positivo: true, rotulo: 'Valor em cada mês' },
    { nome: 'Meses', tipo: 'texto', obrigatorio: true, rotulo: 'Meses (ex.: 1 ou 1,2,3 ou 2-11)' },
    { nome: 'Dia', tipo: 'dia' },
    { nome: 'Conta/Cartão', tipo: 'lista', fonte: 'contasECartoes', rotulo: 'Conta ou cartão' },
    { nome: 'Ativo', tipo: 'simnao', padrao: 'Sim' }
  ]
};
ABAS.Sazonais = { tipo: 'dados', cabecalho: ['Descrição', 'Categoria', 'Valor', 'Meses', 'Dia', 'Conta/Cartão', 'Ativo'] };
PLANILHAS.splice(PLANILHAS.length - 1, 0, { aba: 'Sazonais', titulo: 'Gastos do ano', form: 'sazonais' });
SUBABAS_CAD.splice(SUBABAS_CAD.length - 1, 0, ['Sazonais', 'Gastos do ano']);
PAGINAS_EXTRAS.unshift(['planejamento', 'Planejamento do ano']);
try { if (localStorage.getItem('assessor-aba') === 'planejamento') abaAtual = 'planejamento'; } catch (e) { /* sem armazenamento */ }

function mesesSazonal(txt) {
  const r = new Set();
  String(txt || '').split(/[,;\s]+/).forEach(p => {
    const n = normalizarTexto(p);
    let m = n.match(/^(\d{1,2})-(\d{1,2})$/);
    if (m) { for (let i = +m[1]; i <= +m[2] && i <= 12; i++) if (i >= 1) r.add(i); return; }
    if (/^\d{1,2}$/.test(n) && +n >= 1 && +n <= 12) { r.add(+n); return; }
    if (MESES_ABREV[n.slice(0, 3)]) r.add(MESES_ABREV[n.slice(0, 3)]);
  });
  return r;
}
function sazonalLancado(s, m) {
  const ch = palavrasDesc(s['Descrição'])[0];
  return db.Lancamentos.some(l => l['Tipo'] === 'Saída' && (mesDe(l['Data']) === m || mesDe(l['Mês fatura']) === m) && ((ch && palavrasDesc(l['Descrição']).indexOf(ch) >= 0) || normalizarTexto(l['Descrição']) === normalizarTexto(s['Descrição'])));
}
function sazonaisDoMes(m) {
  const n = Number(m.slice(5));
  return (db.Sazonais || []).filter(s => ehSim(s['Ativo'] || 'Sim') && Number(s['Valor']) > 0 && mesesSazonal(s['Meses']).has(n)).map(s => ({ s, v: arred2(Number(s['Valor'])), lancado: sazonalLancado(s, m) }));
}

// a previsão de cada mês passa a incluir os gastos do ano que ainda não foram lançados
const prevMesR4 = prevMes;
prevMes = function (m, opt) {
  const r = prevMesR4(m, opt);
  if (m < MES) return r;
  const ok = (opt && opt.filtro) || (() => true);
  let extra = 0;
  sazonaisDoMes(m).forEach(x => {
    if (x.lancado) return;
    const pseudo = { 'Descrição': x.s['Descrição'], 'Categoria': x.s['Categoria'], 'Conta/Cartão': x.s['Conta/Cartão'] || '', 'Tipo': 'Saída', 'Valor': x.v };
    if (!ok(pseudo)) return;
    const nome = x.s['Descrição'] + ' (gasto do ano' + (x.s['Dia'] ? ', dia ' + x.s['Dia'] : '') + ')';
    if (ehCartao(x.s['Conta/Cartão'])) { r.faturas = arred2(r.faturas + x.v); r.det.faturas.push([nome + ' no ' + x.s['Conta/Cartão'], x.v]); }
    else { r.contas = arred2(r.contas + x.v); r.det.contas.push([nome, x.v]); }
    extra += x.v;
  });
  if (extra) { r.sazonais = arred2(extra); r.total = arred2(r.contas + r.faturas + r.variaveis + r.compras); r.sobra = arred2(r.entradas - r.total); }
  return r;
};

const SUGESTOES_SAZONAIS = [
  ['IPVA', 'Impostos', '1,2,3', 'Pago em 3 parcelas no começo do ano (ou à vista com desconto em janeiro).'],
  ['IPTU', 'Impostos', '2-11', 'Muitas cidades cobram em 10 parcelas de fevereiro a novembro.'],
  ['Licenciamento do carro', 'Impostos', '7', ''],
  ['Seguro do carro', 'Transporte', '3', ''],
  ['Matrícula escolar', 'Educação', '1', ''],
  ['Material escolar', 'Educação', '1', ''],
  ['Anuidade do cartão', 'Outros', '6', ''],
  ['Imposto de Renda a pagar', 'Impostos', '5', 'Se o IR der imposto a pagar, a primeira cota vence no fim de maio.'],
  ['Presentes de Natal', 'Compras', '12', ''],
  ['Férias e viagem', 'Lazer', '7', ''],
  ['Vacinas e check-up da Pipa', 'Pipa', '3', ''],
  ['Revisão do carro', 'Transporte', '9', '']
];

let planoAno = 'prox';     // 'prox' (12 meses a partir de agora) ou o ano 'AAAA'
let planoMsg = null;
function mesesPlano() {
  if (planoAno === 'prox') return proximosMeses(MES, 12);
  return Array.from({ length: 12 }, (_, i) => planoAno + '-' + pad2(i + 1));
}
/** Por categoria e mês: realizado nos meses que passaram, previsto nos próximos (pela data do gasto). */
function categoriasPorMes(meses) {
  const medCat = mediaVarCat(() => true);
  const t = {};
  const add = (cat, m, v, txt) => { cat = cat || '(sem categoria)'; t[cat] = t[cat] || {}; const c = t[cat][m] = t[cat][m] || { v: 0, itens: [] }; c.v = arred2(c.v + v); if (txt) c.itens.push([txt, v]); };
  const hj = diaChave(HOJE);
  meses.forEach(m => {
    const ls = db.Lancamentos.filter(l => l['Tipo'] === 'Saída' && mesDe(l['Data']) === m);
    ls.forEach(l => add(l['Categoria'], m, Number(l['Valor']) || 0, l['Descrição'] + (dataK(l['Data']) > hj ? ' (data futura)' : '')));
    if (m < MES) return;
    fixosDoMes(m, 'Saída').forEach(x => { if (!x.lancado && !ls.some(l => normalizarTexto(l['Descrição']) === normalizarTexto(x.f['Descrição']))) add(x.f['Categoria'], m, x.valor, x.f['Descrição'] + ' (fixo)'); });
    sazonaisDoMes(m).forEach(x => { if (!x.lancado) add(x.s['Categoria'], m, x.v, x.s['Descrição'] + ' (gasto do ano)'); });
    const varCat = agrupar(ls.filter(l => l['Origem'] !== 'Fixo' && !l['Parcela']), 'Categoria');
    Object.keys(medCat).forEach(k => { const v = arred2(Math.max(0, medCat[k] - (varCat[k] || 0))); if (v >= 1) add(k, m, v, 'Média do dia a dia'); });
    planosAceitos().forEach(({ it, pl }) => pagamentosDoPlano(pl).forEach(p => { if (p.m === m) add(it['Categoria'] || 'Compras', m, p.v, it['Item'] + ' (Buyer)'); }));
  });
  return t;
}
function resumoAno(meses) {
  return meses.map(m => {
    if (m < MES) {
      const ent = somaV(lancMes(m, 'Entrada')), sai = somaV(lancMes(m, 'Saída'));
      const ap = db.Aporte_Reserva.filter(a => mesDe(a['Mês']) === m).reduce((s, a) => s + Number(a['Aporte'] || 0), 0);
      return { m, real: true, entradas: ent, saidas: sai, aporte: arred2(ap), sobra: arred2(ent - sai - ap), saz: arred2(sazonaisDoMes(m).reduce((s, x) => s + x.v, 0)) };
    }
    const p = prevMes(m);
    const jaEnt = m === MES ? somaV(lancMes(m, 'Entrada').filter(l => dataK(l['Data']) <= diaChave(HOJE))) : 0;
    const jaSai = m === MES ? somaV(lancMes(m, 'Saída').filter(l => dataK(l['Data']) <= diaChave(HOJE) && !ehCartao(l['Conta/Cartão']))) : 0;
    return { m, real: false, entradas: arred2(p.entradas + jaEnt), saidas: arred2(p.total + jaSai), aporte: p.aporte, sobra: arred2(p.entradas + jaEnt - p.total - jaSai - p.aporte), saz: p.sazonais || 0, p };
  });
}

function telaPlanejamento() {
  const meses = mesesPlano();
  const res = resumoAno(meses);
  const cats = categoriasPorMes(meses);
  const metaDe = {}; db.Categorias.forEach(c => { metaDe[c['Categoria']] = Number(c['Meta mensal']) || 0; });
  const nomes = Object.keys(cats).sort((a, b) => meses.reduce((s, m) => s + ((cats[b][m] || {}).v || 0), 0) - meses.reduce((s, m) => s + ((cats[a][m] || {}).v || 0), 0));
  const tot = k => arred2(res.reduce((s, r) => s + r[k], 0));
  const anos = [HOJE.getFullYear(), HOJE.getFullYear() + 1];
  const cabMes = m => `<th class="r ${m === MES ? 'mes-atual' : ''}">${nomeMesCurto(m)}${m.slice(0, 4) !== MES.slice(0, 4) || planoAno === 'prox' && m.slice(5) === '01' ? '<span class="nota"> ' + m.slice(2, 4) + '</span>' : ''}</th>`;
  const celula = (cat, m) => {
    const c = (cats[cat] || {})[m];
    if (!c || !c.v) return `<td class="r nota">–</td>`;
    const meta = metaDe[cat], passa = meta && c.v > meta + 0.01;
    return `<td class="r ${m < MES ? 'real' : 'prev'} ${passa ? 'passa' : ''}" data-tip="${esc(linhasTip(cat + ' em ' + rotuloMes(m) + (m < MES ? ' (realizado)' : ' (previsto)'), c.itens.slice(0, 12), c.v) + (meta ? '\nMeta: ' + brl(meta) + (passa ? ' · passa ' + brl(c.v - meta) : '') : ''))}">${brl(c.v).replace('R$ ', '').replace(/,\d\d$/, '')}</td>`;
  };
  const sobraMin = res.filter(r => !r.real).sort((a, b) => a.sobra - b.sobra)[0];
  const sazTot = arred2(res.filter(r => !r.real).reduce((s, r) => s + r.saz, 0));
  const ativos = (db.Sazonais || []).filter(s => ehSim(s['Ativo'] || 'Sim'));
  const jaTem = new Set((db.Sazonais || []).map(s => normalizarTexto(s['Descrição'])));
  return `<div class="titulo-pag"><h2>Planejamento do ano</h2><p>Você vê o ano inteiro: o que já aconteceu, o que está previsto e os gastos que não são todo mês.</p></div>
  <div class="linha" style="margin-bottom:10px">${[['prox', 'Próximos 12 meses']].concat(anos.map(a => [String(a), 'Ano ' + a])).map(([k, n]) => `<button class="btn ${planoAno === k ? '' : 'sec'} peq" data-pano="${k}">${n}</button>`).join('')}</div>
  <div class="kpis">
    <div class="kpi"><div class="rot">Entradas no período</div><div class="val pos">${brl(tot('entradas'))}</div><div class="det">realizado + previsto</div></div>
    <div class="kpi"><div class="rot">Saídas no período</div><div class="val neg">${brl(tot('saidas'))}</div><div class="det">${sazTot ? 'inclui ' + brl(sazTot) + ' de gastos do ano ainda por vir' : 'cadastre abaixo os gastos que não são todo mês'}</div></div>
    <div class="kpi"><div class="rot">Aportes</div><div class="val">${brl(tot('aporte'))}</div><div class="det">planejados e registrados</div></div>
    <div class="kpi"><div class="rot">Mês mais apertado</div><div class="val ${sobraMin && sobraMin.sobra < 0 ? 'neg' : ''}">${sobraMin ? brl(sobraMin.sobra) : '–'}</div><div class="det">${sobraMin ? 'sobra prevista em ' + rotuloMes(sobraMin.m) : 'sem meses futuros'}</div></div>
  </div>
  <div class="card secao"><h2>Resumo mês a mês</h2><div class="tabela"><table class="ano-tab">
    <tr><th></th>${meses.map(cabMes).join('')}<th class="r">Total</th></tr>
    ${[['entradas', 'Entradas', 'pos'], ['saidas', 'Saídas', 'neg'], ['saz', 'Gastos do ano', ''], ['aporte', 'Aporte', ''], ['sobra', 'Sobra', '']].map(([k, n, cl]) => `<tr><th>${n}</th>${res.map(r => `<td class="r ${r.real ? 'real' : 'prev'} ${k === 'sobra' && r.sobra < 0 ? 'neg' : cl}" ${r.p && k === 'saidas' ? `data-tip="${esc(linhasTip('Saídas previstas em ' + rotuloMes(r.m), [].concat(r.p.det.contas, r.p.det.faturas, [['Gastos do dia a dia (média)', r.p.variaveis]], r.p.det.compras).slice(0, 14), r.saidas))}"` : ''}>${r[k] ? brl(r[k]).replace('R$ ', '').replace(/,\d\d$/, '') : '–'}</td>`).join('')}<td class="r"><b>${brl(tot(k)).replace('R$ ', '').replace(/,\d\d$/, '')}</b></td></tr>`).join('')}
  </table></div><p class="nota">Meses em cinza: o que você lançou. Meses em azul: previsão (fixos, faturas, gastos do ano, média do dia a dia e compras aceitas no Buyer). Passe o mouse para ver o detalhe.</p></div>
  <div class="card secao"><h2>Categorias mês a mês</h2><div class="tabela"><table class="ano-tab">
    <tr><th>Categoria</th>${meses.map(cabMes).join('')}<th class="r">Total</th></tr>
    ${nomes.map(cat => `<tr><th>${esc(cat)}${metaDe[cat] ? `<span class="nota"> meta ${brl(metaDe[cat]).replace('R$ ', '').replace(/,\d\d$/, '')}</span>` : ''}</th>${meses.map(m => celula(cat, m)).join('')}<td class="r"><b>${brl(meses.reduce((s, m) => s + ((cats[cat][m] || {}).v || 0), 0)).replace('R$ ', '').replace(/,\d\d$/, '')}</b></td></tr>`).join('')}
  </table></div><p class="nota">Em vermelho: mês em que a categoria passa da meta mensal. Esta tabela é pela data do gasto; o resumo acima segue o caixa (as compras no cartão saem no vencimento da fatura).</p></div>
  <div class="card secao" id="card-sazonais"><h2>Gastos do ano</h2>
    ${ativos.length ? `<div class="saz-lista">${ativos.map(s => { const ms = [...mesesSazonal(s['Meses'])]; return `<div class="saz-item"><b>${esc(s['Descrição'])}</b><span class="nota">${esc(s['Categoria'])} · ${ms.map(n => NOMES_MESES[n - 1]).join(', ')}${s['Conta/Cartão'] ? ' · ' + esc(s['Conta/Cartão']) : ''}</span><span>${brl(s['Valor'])}${ms.length > 1 ? ' <span class="nota">× ' + ms.length + ' = ' + brl(Number(s['Valor']) * ms.length) + '</span>' : ''}</span><button class="btn sec peq" data-saz-del="${esc(s['Descrição'])}" title="Apagar">×</button></div>`; }).join('')}</div>` : '<p class="nota">Nenhum ainda. Comece pelas sugestões abaixo: elas entram na previsão de cada mês.</p>'}
    <div class="saz-form">
      <div><label for="sz-desc">O quê</label><input id="sz-desc" placeholder="Ex.: IPVA"></div>
      <div><label for="sz-cat">Categoria</label><select id="sz-cat">${categoriasDoTipo('Saída').map(c => `<option>${esc(c)}</option>`).join('')}</select></div>
      <div><label for="sz-valor">Valor em cada mês</label><input id="sz-valor" inputmode="decimal" placeholder="R$ 0,00"></div>
      <div><label for="sz-conta">Pago com</label><select id="sz-conta"><option value="">—</option>${opcoes().contasECartoes.map(c => `<option>${esc(c)}</option>`).join('')}</select></div>
    </div>
    <div class="saz-meses" role="group" aria-label="Meses">${NOMES_MESES.map((n, i) => `<label class="chip-mes"><input type="checkbox" value="${i + 1}"> ${n}</label>`).join('')}</div>
    <div class="linha" style="margin-top:8px"><button class="btn" id="sz-salvar">Incluir no planejamento</button>${planoMsg ? `<span class="${planoMsg.ok ? 'pos' : 'neg'}">${esc(planoMsg.t)}</span>` : ''}</div>
    <h3 class="sub-tit">Sugestões comuns</h3>
    <div class="saz-sug">${SUGESTOES_SAZONAIS.filter(s => !jaTem.has(normalizarTexto(s[0]))).map(s => `<button class="chip" data-saz-sug="${esc(s[0])}" ${s[3] ? `data-tip="${esc(s[3])}"` : ''}>+ ${esc(s[0])}</button>`).join('')}</div>
    <p class="nota">Também dá para editar em Cadastro › Gastos do ano. Quando você lança o gasto de verdade (com a mesma palavra na descrição), ele sai da previsão daquele mês.</p>
  </div>`;
}

const telaPainelR4 = telaPainel;
telaPainel = function (c) { return abaAtual === 'planejamento' ? telaPlanejamento(c) : telaPainelR4(c); };

document.addEventListener('click', e => {
  if (abaAtual !== 'planejamento') return;
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.pano) { planoAno = t.dataset.pano; render(); return; }
  if (t.dataset.sazDel) { if (!confirmar('Apagar "' + t.dataset.sazDel + '" do planejamento?')) return; db.Sazonais = db.Sazonais.filter(s => s['Descrição'] !== t.dataset.sazDel); guardar(); render(); return; }
  if (t.dataset.sazSug) {
    const s = SUGESTOES_SAZONAIS.find(x => x[0] === t.dataset.sazSug);
    document.getElementById('sz-desc').value = s[0];
    const cat = document.getElementById('sz-cat'); if ([...cat.options].some(o => o.value === s[1])) cat.value = s[1];
    const ms = mesesSazonal(s[2]);
    document.querySelectorAll('.saz-meses input').forEach(i => { i.checked = ms.has(Number(i.value)); });
    document.getElementById('sz-valor').focus();
    return;
  }
  if (t.id === 'sz-salvar') {
    const desc = document.getElementById('sz-desc').value.trim(), cat = document.getElementById('sz-cat').value;
    const valor = numeroBanco(document.getElementById('sz-valor').value), conta = document.getElementById('sz-conta').value;
    const ms = [...document.querySelectorAll('.saz-meses input:checked')].map(i => i.value);
    if (!desc) planoMsg = { ok: false, t: 'Diga o que é o gasto.' };
    else if (!(valor > 0)) planoMsg = { ok: false, t: 'Informe o valor.' };
    else if (!ms.length) planoMsg = { ok: false, t: 'Marque pelo menos um mês.' };
    else if (contemNumeroSensivel(desc)) planoMsg = { ok: false, t: 'Não use números de documento na descrição.' };
    else {
      const ex = db.Sazonais.find(s => normalizarTexto(s['Descrição']) === normalizarTexto(desc));
      const obj = { 'Descrição': desc, 'Categoria': cat, 'Valor': arred2(Math.abs(valor)), 'Meses': ms.join(','), 'Dia': '', 'Conta/Cartão': conta, 'Ativo': 'Sim' };
      if (ex) Object.assign(ex, obj); else db.Sazonais.push(obj);
      planoMsg = { ok: true, t: desc + (ex ? ' atualizado.' : ' incluído: já está na previsão.') };
      guardar();
    }
    render();
    const c = document.getElementById('card-sazonais'); if (c) c.scrollIntoView({ block: 'nearest' });
  }
});

DESCRICOES.push(
  [/^Planejamento do ano$/, 'Aqui você vê o ano inteiro: o realizado dos meses que passaram e a previsão dos próximos, com os gastos que só aparecem em alguns meses.'],
  [/^Resumo mês a mês/, 'Entradas, saídas, aporte e sobra de cada mês. Os meses passados mostram o que você lançou; os próximos, a previsão.'],
  [/^Categorias mês a mês/, 'Quanto vai em cada categoria em cada mês. Vermelho é mês acima da meta: bom para se preparar com antecedência.'],
  [/^Gastos do ano/, 'IPVA, IPTU, matrícula, Natal, férias: cadastre uma vez e eles entram na previsão dos meses certos, todo ano.'],
  [/^Importar extrato ou fatura/, 'Traga o arquivo do banco (OFX ou CSV) ou cole as linhas do PDF. Eu dou a categoria, separo pagamentos de fatura e aplicações e tiro o que já está lançado.'],
  [/^Aprovar lançamentos importados/, 'Confira a categoria sugerida e clique em Processar. Quando você corrige uma categoria, eu aprendo para a próxima.'],
  [/^Regras de categoria/, 'As regras que aprendi com as suas correções. Apague uma se ela estiver errada.'],
  [/^Conferir com o banco/, 'Digite o saldo que aparece no app do banco. Se não bater, eu mostro a diferença e o que pode explicar.'],
  [/^Índices do mercado/, 'O CDI e a inflação (IPCA) usados em todas as contas de rendimento. Atualize pelo Banco Central ou digite os valores.']
);

// ------------------------------------------------------------ 5 NÚMEROS ATUALIZADOS: CDI E IPCA
const SERIES_BCB = { cdi: 4389, ipca: 13522 };    // CDI anualizado (base 252) e IPCA acumulado em 12 meses
let indicesMsg = null, buscandoIndices = false;
async function serieBCB(n) {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const tm = setTimeout(() => ctl && ctl.abort(), 8000);
  try {
    const r = await fetch('https://api.bcb.gov.br/dados/serie/bcdata.sgs.' + n + '/dados/ultimos/1?formato=json', ctl ? { signal: ctl.signal } : {});
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    const v = Number(String(j[0].valor).replace(',', '.'));
    if (!isFinite(v)) throw new Error('valor inválido');
    return { v, data: j[0].data };
  } finally { clearTimeout(tm); }
}
async function atualizarIndices(silencioso) {
  if (buscandoIndices) return;
  buscandoIndices = true;
  if (!silencioso) { indicesMsg = { ok: true, t: 'Buscando no Banco Central…' }; if (abaAtual === 'investir') render(); }
  try {
    const [cdi, ipca] = await Promise.all([serieBCB(SERIES_BCB.cdi), serieBCB(SERIES_BCB.ipca)]);
    db.cfg.cdi_aa = arred2(cdi.v); db.cfg.ipca_aa = arred2(ipca.v); db.cfg.indices_em = diaChave(HOJE); db.cfg.indices_fonte = 'Banco Central';
    guardar();
    indicesMsg = { ok: true, t: 'Atualizado pelo Banco Central: CDI ' + String(db.cfg.cdi_aa).replace('.', ',') + '% a.a. (' + cdi.data + ') e IPCA ' + String(db.cfg.ipca_aa).replace('.', ',') + '% em 12 meses (' + ipca.data + ').' };
  } catch (e) {
    indicesMsg = silencioso ? null : { ok: false, t: 'Não consegui falar com o Banco Central daqui (' + (e && e.name === 'AbortError' ? 'demorou demais' : 'conexão bloqueada') + '). Digite os valores abaixo ou importe o arquivo de preços com os índices.' };
  }
  buscandoIndices = false;
  if (!silencioso || abaAtual === 'investir') render();
}
function htmlIndices() {
  const em = db.cfg.indices_em, velho = !em || difDias(parseData(em), hoje0()) > 30;
  return `<div class="card secao" id="card-indices"><h2>Índices do mercado</h2>
    <div class="linha">
      <label for="ix-cdi" style="margin:0">CDI % a.a.</label><input id="ix-cdi" inputmode="decimal" style="max-width:90px" value="${String(db.cfg.cdi_aa || '').replace('.', ',')}">
      <label for="ix-ipca" style="margin:0">IPCA 12 meses %</label><input id="ix-ipca" inputmode="decimal" style="max-width:90px" value="${String(db.cfg.ipca_aa || '').replace('.', ',')}">
      <button class="btn sec peq" data-ix="salvar">Salvar</button>
      <button class="btn peq" data-ix="buscar" ${buscandoIndices ? 'disabled' : ''}>Atualizar pelo Banco Central</button>
    </div>
    <p class="nota">${em ? 'Atualizado em ' + dataBR(em) + (db.cfg.indices_fonte ? ' (' + esc(db.cfg.indices_fonte) + ')' : '') + '.' : 'Ainda não atualizado: usando estimativas.'}${velho ? ' <span class="neg">Vale atualizar.</span>' : ''} Esses números entram no rendimento da reserva, nas projeções da carteira, nas alternativas de investimento e no custo de parcelar.</p>
    ${indicesMsg ? `<div class="msg ${indicesMsg.ok ? 'ok' : 'erro'}">${esc(indicesMsg.t)}</div>` : ''}
  </div>`;
}
const htmlCrescimentoR4 = htmlCrescimento;
htmlCrescimento = function () { return htmlIndices() + htmlCrescimentoR4(); };
document.addEventListener('click', e => {
  const t = e.target.closest('[data-ix]');
  if (!t) return;
  if (t.dataset.ix === 'buscar') atualizarIndices(false);
  else {
    const cdi = numeroBanco(document.getElementById('ix-cdi').value), ipca = numeroBanco(document.getElementById('ix-ipca').value);
    if (!(cdi > 0 && cdi < 100) || !(ipca > -10 && ipca < 100)) { indicesMsg = { ok: false, t: 'Valores inválidos. Ex.: CDI 14,9 e IPCA 4,6.' }; render(); return; }
    db.cfg.cdi_aa = arred2(cdi); db.cfg.ipca_aa = arred2(ipca); db.cfg.indices_em = diaChave(HOJE); db.cfg.indices_fonte = 'digitado';
    indicesMsg = { ok: true, t: 'Índices salvos.' }; guardar(); render();
  }
});
// o arquivo de preços também pode trazer os índices e o saldo atualizado dos investimentos
const importarPrecosR4 = importarPrecos;
importarPrecos = function (txt) {
  const j = JSON.parse(txt);
  let extra = 0;
  if (j && j.indices) {
    const cdi = Number(j.indices.cdi), ipca = Number(j.indices.ipca);
    if (cdi > 0 && cdi < 100) { db.cfg.cdi_aa = arred2(cdi); extra++; }
    if (ipca > -10 && ipca < 100) { db.cfg.ipca_aa = arred2(ipca); extra++; }
    if (extra) { db.cfg.indices_em = String(j.indices.data || diaChave(HOJE)).slice(0, 10); db.cfg.indices_fonte = 'arquivo importado'; }
  }
  if (j && Array.isArray(j.carteira)) j.carteira.forEach(x => {
    const a = (db.Carteira || []).find(c => normalizarTexto(c['Ativo']) === normalizarTexto(x.ativo));
    if (a && Number(x.saldo) >= 0) { a['Saldo atual'] = arred2(Number(x.saldo)); extra++; }
  });
  const temPrecos = Array.isArray(j) || Array.isArray(j && j.precos);
  const r = temPrecos ? importarPrecosR4(txt) : { n: 0, ign: 0 };
  r.n += extra;
  return r;
};
// atualiza sozinho quando os índices têm mais de 7 dias (sem incomodar se não der)
setTimeout(() => { const em = db && db.cfg.indices_em; if (!em || difDias(parseData(em), hoje0()) > 7) atualizarIndices(true); }, 4000);

// ------------------------------------------------------------ AVISOS FORA DO APP: CALENDÁRIO (.ics) E NOTIFICAÇÕES
function icsTexto(s) { return String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n'); }
function icsData(d) { return d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()); }
function lembretesAgenda(meses) {
  const ev = [];
  const add = (data, titulo, desc, id) => { if (data >= hoje0()) ev.push({ data, titulo, desc, id }); };
  meses = meses || proximosMeses(MES, 12);
  cartoesAtivos().forEach(k => {
    if (!Number(k['Dia vencimento'])) return;
    const fs = faturasCartao(k['Cartão']).meses;
    meses.forEach(m => {
      const p = m.split('-').map(Number), venc = new Date(p[0], p[1] - 1, Math.min(Number(k['Dia vencimento']), diasNoMes(p[0], p[1])));
      const x = fs[m];
      if (x && x.aberto <= 0.009 && x.total > 0) return;
      add(venc, 'Fatura ' + k['Cartão'] + (x && x.aberto ? ' ' + brl(x.aberto) : ''), 'Vencimento da fatura do ' + k['Cartão'] + '. Pague pela transferência da conta para o cartão no Assessor.', 'fat-' + k['Cartão'] + '-' + m);
    });
  });
  meses.forEach(m => {
    fixosDoMes(m, 'Saída').forEach(x => { if (!x.lancado && !ehCartao(x.f['Conta/Cartão'])) { const p = m.split('-').map(Number); add(new Date(p[0], p[1] - 1, x.dia), x.f['Descrição'] + ' ' + brl(x.valor), 'Conta fixa' + (x.f['Conta/Cartão'] ? ' pela ' + x.f['Conta/Cartão'] : '') + '.', 'fixo-' + x.f['Descrição'] + '-' + m); } });
    sazonaisDoMes(m).forEach(x => { if (!x.lancado) { const p = m.split('-').map(Number); add(new Date(p[0], p[1] - 1, Math.min(Number(x.s['Dia']) || 10, diasNoMes(p[0], p[1]))), x.s['Descrição'] + ' ' + brl(x.v), 'Gasto do ano planejado no Assessor.', 'saz-' + x.s['Descrição'] + '-' + m); } });
    const p = m.split('-').map(Number);
    add(new Date(p[0], p[1] - 1, 5), 'Conferir saldo das contas', 'Abra o Assessor › Cadastro › Contas e confira o saldo com o app do banco.', 'conf-' + m);
  });
  planosAceitos().forEach(({ it, pl }) => { const d = parseData(pl.dia || pl.venc); if (d) add(d, 'Comprar: ' + it['Item'], 'Plano aceito no Buyer: ' + (pl.n > 1 ? pl.n + 'x de ' + brl(pl.parcela) : brl(pl.total)) + ' no ' + pl.forma + '.', 'buyer-' + it['Item']); });
  return ev.sort((a, b) => a.data - b.data);
}
function gerarICS() {
  const carimbo = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const ls = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Assessor Financeiro//PT-BR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Assessor Financeiro'];
  lembretesAgenda().forEach(e => {
    const fim = addDias(e.data, 1);
    ls.push('BEGIN:VEVENT', 'UID:' + icsTexto(normalizarTexto(e.id).replace(/[^a-z0-9-]+/g, '-')) + '@assessor-financeiro', 'DTSTAMP:' + carimbo, 'DTSTART;VALUE=DATE:' + icsData(e.data), 'DTEND;VALUE=DATE:' + icsData(fim),
      'SUMMARY:' + icsTexto(e.titulo), 'DESCRIPTION:' + icsTexto(e.desc), 'TRANSP:TRANSPARENT',
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsTexto(e.titulo), 'TRIGGER:-PT15H', 'END:VALARM', 'END:VEVENT');
  });
  ls.push('END:VCALENDAR');
  return ls.map(l => l.length > 74 ? l.match(/.{1,74}/g).join('\r\n ') : l).join('\r\n') + '\r\n';
}

const NOTIF_CHAVE = 'assessor-notificados';
function notificacoesSuportadas() { return typeof window.Notification === 'function'; }
function notificar(silenciosoSeNada) {
  if (!db || !db.cfg.notificacoes || !notificacoesSuportadas() || Notification.permission !== 'granted' || document.body.classList.contains('bloqueado')) return 0;
  let ja = [];
  try { ja = JSON.parse(localStorage.getItem(NOTIF_CHAVE) || '[]'); } catch (e) { ja = []; }
  const novos = avisosNaoLidos(gerarAvisos()).filter(a => (a.nivel === 'erro' || a.nivel === 'aviso' || a.tipo === 'compra') && ja.indexOf(a.id) < 0);
  novos.slice(0, 3).forEach(a => { try { const n = new Notification('Assessor: ' + a.titulo, { body: a.texto, tag: a.id }); n.onclick = () => { window.focus(); irPara(a.aba); }; } catch (e) { /* alguns navegadores só notificam via service worker */ } });
  try { localStorage.setItem(NOTIF_CHAVE, JSON.stringify(ja.concat(novos.map(a => a.id)).slice(-300))); } catch (e) { /* sem armazenamento */ }
  return novos.length;
}
setInterval(() => notificar(true), 60 * 60 * 1000);
setTimeout(() => notificar(true), 6000);

const htmlAvisosR4 = htmlAvisos;
htmlAvisos = function () {
  const sup = notificacoesSuportadas(), perm = sup ? Notification.permission : 'indisponivel';
  const ativo = db.cfg.notificacoes && perm === 'granted';
  return htmlAvisosR4() + `<div class="av-fora">
    <b>Avisos fora do app</b>
    <div class="linha" style="margin-top:6px">
      <button class="btn sec peq" data-avf="ics" title="Faturas, contas fixas, gastos do ano, compras aceitas e conferência de saldo dos próximos 12 meses">📅 Baixar lembretes para a agenda</button>
      ${sup ? `<button class="btn sec peq" data-avf="notif">${ativo ? '🔕 Desligar notificações' : '🔔 Ligar notificações'}</button>` : ''}
    </div>
    <p class="nota" style="margin:6px 0 0">A agenda (.ics) funciona no Google Agenda, Outlook e iPhone, com alerta na véspera, mesmo com o app fechado. Baixe de novo quando mudar algo. ${sup ? (perm === 'denied' ? 'As notificações estão bloqueadas no navegador: libere nas configurações do site.' : 'As notificações aparecem enquanto o app estiver aberto em alguma aba.') : ''}</p>
  </div>`;
};
document.addEventListener('click', e => {
  const t = e.target.closest('[data-avf]');
  if (!t) return;
  e.stopPropagation();
  if (t.dataset.avf === 'ics') { baixar('assessor-lembretes.ics', gerarICS(), 'text/calendar;charset=utf-8'); avisoRapido('Arquivo baixado: abra para importar na sua agenda.'); }
  else if (t.dataset.avf === 'notif') {
    if (db.cfg.notificacoes && Notification.permission === 'granted') { db.cfg.notificacoes = false; guardar(); painelAberto = null; abrirPainel('avisos'); return; }
    Notification.requestPermission().then(p => {
      db.cfg.notificacoes = p === 'granted'; guardar();
      avisoRapido(p === 'granted' ? 'Notificações ligadas.' : 'O navegador não liberou as notificações.');
      if (p === 'granted') { try { localStorage.removeItem(NOTIF_CHAVE); } catch (x) { /* ok */ } notificar(); }
      painelAberto = null; abrirPainel('avisos');
    });
  }
}, true);

// ------------------------------------------------------------ TELAS MAIS CURTAS
// Buyer: o conselho de cada desejo fica só no card do item; no mês escolhido você aceita ou desfaz direto
const htmlSugestaoR4 = htmlSugestao;
htmlSugestao = function (recs) {
  const h = htmlSugestaoR4(recs);
  const a = h.indexOf('<h3 style="font-size:14px;margin:14px 0 6px">Conselho para cada desejo</h3>');
  if (a < 0) return h;
  const f = h.indexOf('<div class="msg erro">Não couberam', a);
  return h.slice(0, a) + (f >= 0 ? h.slice(f) : h.slice(h.lastIndexOf('</div>')));
};
const detalheMesLimiteR4 = detalheMesLimite;
detalheMesLimite = function (s, m) {
  const h = detalheMesLimiteR4(s, m);
  const cp = s.comp[m] || [];
  const vistos = new Set(), bts = [];
  cp.filter(x => x.tipo === 'sug' || x.tipo === 'aceito').forEach(x => {
    if (x.idx === undefined || vistos.has(x.idx)) return;
    vistos.add(x.idx);
    const it = db.Compras_Futuras[x.idx];
    if (!it) return;
    bts.push(x.tipo === 'sug' ? `<button class="btn peq" data-bx3="aceitar" data-idx="${x.idx}">Aceitar ${esc(it['Item'])}</button>` : `<button class="btn sec peq" data-bx3="desfazer" data-idx="${x.idx}">Desfazer ${esc(it['Item'])}</button>`);
  });
  return bts.length ? h.slice(0, h.lastIndexOf('</div>')) + `<div class="linha lim-acoes">${bts.join('')}<span class="nota">Aceitar põe a compra na sua previsão. Detalhes e outras opções no card de cada item, em Lista de desejos.</span></div></div>` : h;
};

// caixas recolhíveis: clique no título para abrir ou fechar; o app lembra a sua escolha
const RECOLHER_PADRAO = [/^Agente Buyer/, /^Comparativo com/, /^Limites de gasto/, /^Investimentos parecidos/, /^Outras formas de investir/, /^Quero comprar/, /^Regras de categoria/, /^Agente investidor/, /^Análise do Assessor/];
const CHAVE_RECOLHER = 'assessor-recolhidos';
function estadoRecolher() { try { return JSON.parse(localStorage.getItem(CHAVE_RECOLHER) || '{}'); } catch (e) { return {}; } }
function chaveCard(txt) { return (abaAtual + '|' + String(txt).replace(/[\d.,]+|R\$|\(|\)|%/g, '').replace(/\s+/g, ' ').trim()).slice(0, 60); }
function aplicarRecolher() {
  const raiz = document.getElementById('conteudo');
  if (!raiz) return;
  const est = estadoRecolher();
  raiz.querySelectorAll('.card').forEach(card => {
    if (card.tagName === 'DETAILS' || card.parentElement.closest('.card')) return;
    const h2 = card.querySelector('h2');
    if (!h2) return;
    const cab = [...card.children].find(ch => ch === h2 || ch.contains(h2));
    if (!cab || card.children.length < 2) return;
    const tit = h2.textContent.trim(), k = chaveCard(tit);
    let fechado = est[k] !== undefined ? est[k] : RECOLHER_PADRAO.some(re => re.test(tit));
    if (/^Quero comprar/.test(tit) && typeof buyerEdit !== 'undefined' && buyerEdit !== null) fechado = false;
    card.classList.add('recolhivel'); cab.classList.add('cab-rec');
    card.classList.toggle('fechado', !!fechado);
    card.dataset.rk = k;
    h2.setAttribute('role', 'button'); h2.setAttribute('tabindex', '0'); h2.setAttribute('aria-expanded', fechado ? 'false' : 'true');
  });
}
function alternarCard(h2) {
  const card = h2.closest('.card.recolhivel');
  if (!card) return;
  const fechado = !card.classList.contains('fechado');
  card.classList.toggle('fechado', fechado);
  h2.setAttribute('aria-expanded', fechado ? 'false' : 'true');
  const est = estadoRecolher(); est[card.dataset.rk] = fechado;
  try { localStorage.setItem(CHAVE_RECOLHER, JSON.stringify(est)); } catch (e) { /* sem armazenamento */ }
}
document.addEventListener('click', e => {
  const h2 = e.target.closest('.card.recolhivel > .cab-rec h2, .card.recolhivel > h2.cab-rec');
  if (!h2 || e.target.closest('button, a, input, select, label')) return;
  alternarCard(h2);
});
document.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.card.recolhivel h2[role="button"]')) { e.preventDefault(); alternarCard(e.target); }
});

// as caixas recolhíveis acompanham cada render
const renderR4c = render;
render = function () {
  renderR4c();
  try { aplicarRecolher(); } catch (e) { console.error(e); }
};

// ------------------------------------------------------------ AJUSTES DO APP WEB
// No app web quem protege os dados é o login (e-mail e senha) e o banco da conta: o PIN e a trava local não são usados.
const htmlPerfilWeb = htmlPerfil;
htmlPerfil = function () {
  const conta = (typeof usuario !== 'undefined' && usuario && usuario.email) ? esc(usuario.email) : 'sua conta';
  return htmlPerfilWeb()
    .replace(/(<summary>🔒 Login e segurança<\/summary>)[\s\S]*?(<\/details>)/, '$1<p class="nota">Você entra com o e-mail <b>' + conta + '</b> e a sua senha. Seus dados ficam guardados na sua conta, num banco protegido em que cada pessoa só vê os próprios dados, e o banco guarda sozinho as versões das últimas horas. Para trocar a senha, saia e use "Esqueci a senha".</p>$2')
    .replace(/Seus dados ficam guardados neste navegador\. Use Cadastro › Baixar backup para ter uma cópia\./, 'Seus dados ficam guardados na sua conta. Use Cadastro › Baixar backup para ter uma cópia no computador.')
    .replace('Assessor Financeiro, versão 01 (arquivo para testes).', 'Assessor Financeiro, versão 01.');
};
document.addEventListener('click', e => {
  const t = e.target.closest('[data-pf="sair"]');
  if (!t) return;
  e.stopPropagation();
  fecharPainel();
  sair();
}, true);

// o Agente Buyer da versão 01 mantém o botão de análise com IA do app web
const painelAgenteWeb = painelAgente;
painelAgente = function (recs) {
  const ia = db.BuyerIA;
  const bloco = `<div class="buyer-ia"><div class="linha" style="justify-content:space-between;gap:8px;flex-wrap:wrap">
      <span class="nota">Quer uma segunda opinião? O agente com IA revisa o plano e sugere as próximas ações.${textoUsoIA()}</span>
      <button class="btn peq" data-buyer-ia="1" ${buyerOcupado ? 'disabled' : ''}>${buyerOcupado ? 'Analisando...' : ia ? 'Analisar de novo' : 'Analisar meu plano com IA'}</button></div>
    ${ia ? `<div class="resposta ${ia.erro ? 'msg erro' : ''}" id="buyer-ia-txt">${md(ia.texto)}</div>${ia.ocupado ? '' : `<div class="aviso-legal">Análise de ${dataBR(ia.em)}. Confira preços e condições na loja antes de comprar.</div>`}` : ''}
  </div>`;
  return painelAgenteWeb(recs).replace('<div class="baloes">', bloco + '<div class="baloes">');
};
// os dois agentes com IA ficam abertos por padrão no app web
['Agente Buyer', 'Agente investidor'].forEach(t => { const i = RECOLHER_PADRAO.findIndex(re => re.test(t)); if (i >= 0) RECOLHER_PADRAO.splice(i, 1); });

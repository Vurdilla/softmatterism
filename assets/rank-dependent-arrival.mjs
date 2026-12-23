import { ArrivalTrial, checkpoint, freshSeed } from './rank-dependent-arrival-model.mjs';
import { theory } from './rank-dependent-arrival-theory.mjs';

const colors = ['#82517b', '#3265a0', '#167c85', '#92711f', '#bf5840', '#43783f'];
const accent = '#71475b';
const muted = '#555651';
const ink = '#222321';
const maximumRate = theory.rates.at(-1);
const format = (value, digits = 3) => value === null ? '∞' :
  value === 0 ? '0' : value < .001 || value >= 10000 ? value.toExponential(2) : Number(value.toFixed(digits)).toString();

function interpolate(row, rank, rate) {
  if (rate === 0) return row.zero[rank];
  const values = row.curves[rank];
  const optimum = row.optima[rank];
  const points = theory.rates.map((x, i) => [x, values[i]]);
  if (optimum[0] > 0) points.push(optimum);
  points.sort((a, b) => a[0] - b[0]);
  if (rate < points[0][0]) {
    if (row.zero[rank] !== null) return row.zero[rank] + (points[0][1] - row.zero[rank]) * rate / points[0][0];
    // The displayed slider has a 0.001 minimum positive step. This branch
    // handles a manually entered rate below the tabulated positive grid.
    return points[0][1];
  }
  const upper = points.findIndex(([x]) => x >= rate);
  if (upper <= 0) return upper === 0 ? points[0][1] : points.at(-1)[1];
  const [a, va] = points[upper - 1];
  const [b, vb] = points[upper];
  if (a === b) return vb;
  const weight = Math.log(rate / a) / Math.log(b / a);
  return Math.exp(Math.log(va) * (1 - weight) + Math.log(vb) * weight);
}

function plotWidth(svg) { return Math.max(280, Math.round(svg.getBoundingClientRect().width || 500)); }
function setPlot(svg, width, height, markup) {
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.innerHTML = markup;
}
const line = (x1, y1, x2, y2, options = '') => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" ${options}/>`;
const label = (x, y, value, options = '') => `<text x="${x}" y="${y}" ${options}>${value}</text>`;
const circle = (x, y, radius, options = '') => `<circle cx="${x}" cy="${y}" r="${radius}" ${options}/>`;
const path = (points, options = '') => `<path d="${points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)}`).join(' ')}" ${options}/>`;

function drawTrial(svg, trial) {
  const width = plotWidth(svg), height = 300;
  const left = 34, right = width - 19, top = 36, laneHeight = 36;
  const limit = 4;
  svg.setAttribute('aria-label', `Walker positions. ${trial.walkers.map(walker=>`W${walker.id}, ${walker.arrival===null?`distance ${format(walker.position,2)}${walker.position>limit?', off screen':''}, ${walker.resetCount} resets`:`arrived at ${format(walker.arrival,4)}`}`).join('. ')}`);
  const x = (position) => left + Math.min(limit, Math.max(0, position)) / limit * (right-left);
  let markup = `<title>Six independent walkers searching for the target at zero</title>
    <defs><marker id="arrival-reset-tip" markerWidth="5" markerHeight="5" refX="4" refY="2.5" orient="auto"><path d="M0 0 L5 2.5 L0 5 Z" fill="${muted}"/></marker></defs>`;
  markup += label(left, 14, 'Target', `fill="${accent}" font-weight="700"`);
  markup += label(right, 14, 'Open half-line →', 'text-anchor="end"');
  for (let i = 0; i <= limit; i++) {
    markup += line(x(i), top - 8, x(i), top + 6 * laneHeight - 8,
      `stroke="${i === 0 ? accent : '#dedad5'}" stroke-width="${i === 0 ? 3 : 1}"`);
    markup += label(x(i), top + 6 * laneHeight + 8, i, 'text-anchor="middle"');
  }
  markup += label((left+right)/2, height - 9, 'Distance x / d̄', 'text-anchor="middle"');
  for (const walker of trial.walkers) {
    const y = top + (walker.id - 1) * laneHeight + 9;
    const color = colors[walker.id - 1];
    const home = x(walker.home), position = x(walker.position);
    markup += line(left, y, right, y, 'stroke="#e2ddd8"');
    markup += label(3, y + 4, `W${walker.id}`, `font-weight="700" fill="${color}"`);
    markup += `<path d="M${home},${y-13} l13,13 -13,13 -13,-13 Z" fill="#fff" stroke="${color}" stroke-width="1.6"/>`;
    if (walker.lastReset && trial.time - walker.lastReset.time < .18 && walker.arrival === null) {
      markup += line(x(walker.lastReset.from), y - 9, home, y - 9, `stroke="${muted}" stroke-width="1.7" stroke-dasharray="4 3" marker-end="url(#arrival-reset-tip)"`);
    }
    if (walker.arrival !== null) {
      markup += circle(left, y, 9, `fill="${color}"`);
      markup += label(left, y + 4, '✓', 'fill="white" text-anchor="middle" font-weight="700"');
      markup += label(left + 15, y + 4, `Arrived · ${format(walker.arrival)}`, `fill="${color}" font-weight="650"`);
    } else if (walker.position > limit) {
      markup += `<path d="M${right-10},${y-8} L${right},${y} L${right-10},${y+8} Z" fill="${color}"/>`;
      markup += label(right-14, y-8, `x=${format(walker.position, 1)}`, `fill="${color}" text-anchor="end"`);
    } else {
      markup += circle(position, y, 9, `fill="${color}" stroke="#fff" stroke-width="1.5"`);
      markup += label(position, y+4, walker.id, 'fill="white" text-anchor="middle" font-weight="700"');
    }
  }
  setPlot(svg, width, height, markup);
}

function drawMean(svg, row, rank, rate) {
  const width = plotWidth(svg), height = 290;
  const left = 54, right = width - 18, top = 24, bottom = height - 48;
  const values = row.curves[rank], [optimalRate, minimum] = row.optima[rank];
  const current = interpolate(row, rank, rate);
  const logarithmic = rank >= 4;
  const transform = (value) => logarithmic ? Math.log10(value) : value;
  const all = [...values, minimum, ...(row.zero[rank] !== null ? [row.zero[rank]] : [])];
  const lo = Math.min(...all.map(transform)), hi = Math.max(...all.map(transform));
  const pad = Math.max((hi-lo)*.07, Math.abs(lo)*.0002);
  const yLow = logarithmic ? lo-pad : Math.max(0,lo-pad);
  const yHigh = hi+pad;
  const x = (r) => left + Math.log1p(r/.001)/Math.log1p(maximumRate/.001)*(right-left);
  const y = (m) => bottom - (transform(m)-yLow)/(yHigh-yLow)*(bottom-top);
  let markup = `<title>Numerical mean arrival time for rank ${rank+1} versus reset rate</title>`;
  for (let i=0; i<=4; i++) {
    const tick = yLow + i*(yHigh-yLow)/4;
    const v = logarithmic ? 10**tick : tick;
    const py = bottom - i*(bottom-top)/4;
    markup += line(left, py, right, py, 'stroke="#e1dcd7"');
    markup += label(left-8, py+4, format(v, 2), 'text-anchor="end"');
  }
  const ticks = width < 450 ? [0, .01, .1, 1, 20] : [0, .01, .1, 1, 5, 20];
  for (const r of ticks) {
    markup += line(x(r), top, x(r), bottom, 'stroke="#eee9e4"');
    markup += label(x(r), bottom+18, r, 'text-anchor="middle"');
  }
  markup += line(left, top, left, bottom, 'stroke="#847b75"');
  markup += line(left, bottom, right, bottom, 'stroke="#847b75"');
  markup += label(left, 12, `Mean ⟨T₍${rank+1}₎⟩ D/d̄²${logarithmic ? ' (log scale)' : ''}`, 'font-weight="650"');
  markup += label((left+right)/2, height-7, 'Reset rate ρ = rd̄²/D', 'text-anchor="middle"');
  const points = theory.rates.map((r, i) => [r, values[i]]);
  if (row.zero[rank] !== null) points.unshift([0, row.zero[rank]]);
  if (optimalRate > 0) points.push([optimalRate, minimum]);
  points.sort((a,b) => a[0]-b[0]);
  markup += path(points.map(([r, m]) => [x(r), y(m)]), `fill="none" stroke="${accent}" stroke-width="2.5" stroke-linejoin="round"`);
  if (row.zero[rank] === null) markup += label(left+5, top+15, '∞ ↑', `fill="${accent}" font-weight="750"`);
  markup += line(x(rate), top, x(rate), bottom, 'stroke="#3265a0" stroke-dasharray="4 4"');
  markup += circle(x(optimalRate), y(minimum), 6, 'fill="#fff" stroke="#167c85" stroke-width="2.5"');
  if (current !== null) markup += circle(x(rate), y(current), 3.5, 'fill="#3265a0" stroke="#fff" stroke-width=".8"');
  setPlot(svg, width, height, markup);
}

function drawOptima(svg, row, rank) {
  const width = plotWidth(svg), height = 290;
  const left = 46, right = width-20, top = 24, bottom = height-48;
  const equal = theory.rows[0].optima.map(([r]) => r);
  const rates = row.optima.map(([r]) => r);
  svg.setAttribute('aria-label',`Optimal rates by rank. Spread: ${rates.map(r=>format(r)).join(', ')}. Same distance: ${equal.map(r=>format(r)).join(', ')}. Selected rank ${rank+1}.`);
  const highest = Math.max(...rates);
  const ceiling = Math.max(3, Math.ceil(Math.max(highest, ...equal)));
  const x = (i) => left + i/5*(right-left);
  const y = (r) => bottom - r/ceiling*(bottom-top);
  let markup = '<title>Optimal rate for each of the six arrival ranks, compared with equal starts</title>';
  for (let j=0; j<=ceiling; j++) {
    markup += line(left,y(j),right,y(j),'stroke="#e1dcd7"');
    markup += label(left-8,y(j)+4,j,'text-anchor="end"');
  }
  for (let i=0;i<6;i++) markup += label(x(i),bottom+18,i+1,'text-anchor="middle"');
  markup += line(x(rank),top,x(rank),bottom,'stroke="#3265a0" stroke-dasharray="4 4"');
  markup += label(left,12,'Optimal reset rate ρ*','font-weight="650"');
  markup += label((left+right)/2,height-7,'Arrival rank k','text-anchor="middle"');
  markup += path(equal.map((r,i)=>[x(i),y(r)]),'fill="none" stroke="#827e79" stroke-width="2" stroke-dasharray="5 5"');
  markup += path(rates.map((r,i)=>[x(i),y(r)]),`fill="none" stroke="${accent}" stroke-width="2.5"`);
  for (let i=0;i<6;i++) {
    markup += circle(x(i),y(rates[i]),i===rank?6:4,`fill="${i===rank?'#3265a0':accent}" stroke="#fff" stroke-width="1.2"`);
    if (highest-rates[i] <= .001*Math.max(1, highest)) markup += circle(x(i),y(rates[i]),9,'fill="none" stroke="#167c85" stroke-width="2"');
  }
  if (row.cv===0) markup += path(equal.map((r,i)=>[x(i),y(r)]),'fill="none" stroke="#827e79" stroke-width="1.5" stroke-dasharray="3 6"');
  setPlot(svg,width,height,markup);
}

function initialize(container) {
  const root = document.createElement('div');
  root.className = 'arrival-demo';
  root.innerHTML = `
    <section class="arrival-panel" aria-labelledby="arrival-settings">
      <h2 id="arrival-settings">Search settings</h2>
      <div class="arrival-controls">
        <label>Starting positions<select data-position><option value="same">Same distance</option><option value="spread">Spread distances</option></select></label>
        <label>Arrivals needed <select data-rank>${Array.from({length:6},(_,i)=>`<option value="${i+1}">${i+1} of 6</option>`).join('')}</select></label>
        <div class="arrival-rate"><label for="arrival-rate-value">Reset rate ρ</label><div><input id="arrival-rate-value" type="number" min="0" max="${maximumRate}" step="0.001" value="1" data-rate><input aria-label="Reset rate" type="range" min="0" max="1000" step="1" data-rate-slider></div><div class="arrival-range-label"><span>0 · no resetting</span><span>${maximumRate}</span></div></div>
        <div data-spread-box hidden class="arrival-spread"><label for="arrival-spread">Starting-distance spread (CV) <output data-cv>0.30</output></label><input type="range" id="arrival-spread" min="0" max="20" step="1" value="12"><div class="arrival-range-label"><span>0</span><span>0.50</span></div><div class="arrival-presets" aria-label="Spread presets">${[.10,.30,.45].map(cv=>`<button type="button" data-preset="${cv}">CV ${cv.toFixed(2)}</button>`).join('')}</div><p class="arrival-caption">Symmetric hexagon projection · mean distance 1</p></div>
      </div>
    </section>
    <section class="arrival-panel" aria-labelledby="arrival-live">
      <div class="arrival-panel-heading"><h2 id="arrival-live">Live trial</h2><div class="arrival-playback"><button type="button" class="arrival-primary" data-run>Run</button><button type="button" data-new>New trial</button><button type="button" data-replay>Replay</button><label>Speed <select data-speed><option value=".25">0.25×</option><option value="1" selected>1×</option><option value="5">5×</option><option value="25">25×</option></select></label></div></div>
      <div class="arrival-metrics"><div><span>Simulation time (tD/d̄²)</span><strong data-time>0.000</strong></div><div><span>Arrivals so far</span><strong data-count>0 / 6</strong></div><div><span>Completion time (T₍k₎D/d̄²)</span><strong data-completion>Waiting</strong></div></div>
      <div class="arrival-live-grid"><div><svg data-trial class="arrival-plot" role="img" aria-label="Live walker positions and reset events"></svg><p class="arrival-legend"><span>● Walker</span><span>◇ Home position</span><span>⇢ Reset jump</span><span>✓ Arrived</span><span>▶ Off screen</span></p><p data-status class="arrival-caption" role="status">Paused · ready to run</p></div>
        <div class="arrival-record"><h3>Arrival record</h3><table><thead><tr><th scope="col">Rank</th><th scope="col">Walker</th><th scope="col">Time</th></tr></thead><tbody data-record></tbody></table></div></div>
      <p class="arrival-caption">One realization of six independent walks. The trial continues until all six arrive.</p>
    </section>
    <section class="arrival-panel" aria-labelledby="arrival-theory"><div class="arrival-panel-heading"><h2 id="arrival-theory">Theory across repeated trials</h2><button type="button" data-use-min>Use optimal rate</button></div>
      <div class="arrival-theory-grid" data-graphs><div class="arrival-chart"><h3 data-mean-heading>Mean time to first arrival</h3><svg class="arrival-plot" data-mean role="img" aria-label="Mean ordered arrival time versus reset rate"></svg><p class="arrival-legend"><span>━ Theoretical mean</span><span class="arrival-active">● Selected rate</span><span class="arrival-optimum">○ Minimum</span></p><p data-mean-info class="arrival-result"></p><p data-zero class="arrival-caption"></p></div>
      <div class="arrival-chart" data-optima-box hidden><h3>Optimal rate by arrival rank</h3><svg class="arrival-plot" data-optima role="img" aria-label="Optimal rates by rank for spread and equal distances"></svg><p class="arrival-legend"><span>━ Spread distances</span><span>┄ Same distance</span><span class="arrival-optimum">○ Highest optimum</span></p><p data-peak class="arrival-result"></p><p data-distances class="arrival-caption"></p></div></div>
      <p class="arrival-caption">Numerical evaluation of independent Brownian first-passage theory. The mean-time plot uses a logarithmic rate axis extended to include zero. Infinite means are indicated by ∞. Reset rates are per walker.</p>
    </section>`;
  const get = (name) => root.querySelector(`[data-${name}]`);
  const trialSvg = get('trial'), meanSvg = get('mean'), optimaSvg = get('optima');
  let rate = 1, rank = 0, spreadIndex = 12, spread = false, running = false;
  let seed = freshSeed(), trial = new ArrivalTrial({ rate, cv: 0, seed });
  let lastFrame, accumulator = 0, previousRecord = '';
  const row = () => theory.rows[spread ? spreadIndex : 0];
  const sliderRate = () => Math.round(1000*Math.log1p(rate/.1)/Math.log1p(maximumRate/.1));
  const rateSlider = get('rate-slider'), cvSlider = root.querySelector('#arrival-spread');

  function runState() {
    get('run').textContent = running ? 'Pause' : 'Run';
    get('run').disabled = trial.finished;
    get('status').textContent = trial.finished ? 'Trial complete · all six arrived' : running ? 'Running' : 'Paused';
  }

  function renderLive() {
    get('time').textContent = trial.time.toFixed(3);
    get('count').textContent = `${trial.arrivals.length} / 6`;
    const completion = trial.arrivals[rank];
    get('completion').textContent = completion ? format(completion.time, 4) : 'Waiting';
    const record = `${trial.arrivals.length}/${rank}`;
    if (record !== previousRecord) {
      get('record').innerHTML = Array.from({length:6},(_,i)=>{
        const arrival = trial.arrivals[i];
        return `<tr${i===rank?' class="arrival-selected"':''}><td>${i+1}${i===rank?'<span class="arrival-threshold"> · needed</span>':''}</td><td>${arrival?`<span style="color:${colors[arrival.id-1]};font-weight:700">W${arrival.id}</span>`:'—'}</td><td>${arrival?format(arrival.time,4):'—'}</td></tr>`;
      }).join('');
      previousRecord = record;
    }
    drawTrial(trialSvg,trial);
  }

  function renderTheory() {
    const reference = row(), [optimalRate, mean] = reference.optima[rank];
    get('mean-heading').textContent = `Mean time to arrival ${rank+1} of 6`;
    get('mean-info').textContent = `Selected ρ = ${format(rate)} · mean ${format(interpolate(reference,rank,rate),4)} | Minimum at ρ* = ${format(optimalRate)} · mean ${format(mean,4)}`;
    const zero=reference.zero[rank];
    get('zero').textContent = `At ρ = 0, mean = ${format(zero, 4)}${zero===null?' (diverges)':` · optimal resetting reduces the mean by ${format(100*(1-mean/zero),2)}%`}.`;
    drawMean(meanSvg,reference,rank,rate);
    get('optima-box').hidden = !spread;
    get('graphs').classList.toggle('arrival-two-charts',spread);
    if (spread) {
      const rates=reference.optima.map(([r])=>r), highest=Math.max(...rates);
      const peak=rates.flatMap((r,i)=>highest-r<=.001*Math.max(1,highest)?[i+1]:[]);
      get('peak').textContent=`Highest optimum · rank${peak.length>1?'s':''} ${peak.join(' and ')} (ρ* ≈ ${format(highest)})`;
      get('distances').textContent=`Starting distances dᵢ/d̄ = ${reference.distances.map(d=>format(d,3)).join(', ')}.`;
      drawOptima(optimaSvg,reference,rank);
    }
  }

  function restart(reuseSeed=false) {
    if (!reuseSeed) seed = freshSeed();
    trial = new ArrivalTrial({rate,cv:row().cv,seed});
    accumulator=0; lastFrame=undefined; previousRecord='';
    runState(); renderLive();
  }

  function commitRate(value) {
    if (!Number.isFinite(value)) value=rate;
    const next = Math.min(maximumRate,Math.max(0,Math.round(value*1000)/1000));
    get('rate').value=next;
    if (next!==rate) {rate=next; restart(); renderTheory();}
    rateSlider.value=sliderRate();
    rateSlider.setAttribute('aria-valuetext',format(rate));
  }

  function commitSpread(index) {
    const next=Math.min(theory.rows.length-1,Math.max(0,Number(index)));
    get('cv').textContent=theory.rows[next].cv.toFixed(3);
    cvSlider.value=next;
    cvSlider.setAttribute('aria-valuetext',theory.rows[next].cv.toFixed(3));
    for (const button of root.querySelectorAll('[data-preset]')) button.setAttribute('aria-pressed',String(Math.abs(Number(button.dataset.preset)-theory.rows[next].cv)<1e-8));
    if(next!==spreadIndex){spreadIndex=next;restart();renderTheory();}
  }

  get('position').addEventListener('change',()=>{spread=get('position').value==='spread';get('spread-box').hidden=!spread;restart();renderTheory();});
  get('rank').addEventListener('change',()=>{rank=Number(get('rank').value)-1;renderLive();renderTheory();});
  get('rate').addEventListener('change',()=>commitRate(get('rate').valueAsNumber));
  rateSlider.addEventListener('input',()=>{
    get('rate').value=(.1*Math.expm1(Number(rateSlider.value)/1000*Math.log1p(maximumRate/.1))).toFixed(3);
    rateSlider.setAttribute('aria-valuetext',get('rate').value);
  });
  rateSlider.addEventListener('change',()=>commitRate(get('rate').valueAsNumber));
  cvSlider.addEventListener('input',()=>{
    get('cv').textContent=theory.rows[Number(cvSlider.value)].cv.toFixed(3);
    cvSlider.setAttribute('aria-valuetext',get('cv').textContent);
  });
  cvSlider.addEventListener('change',()=>commitSpread(cvSlider.value));
  for(const button of root.querySelectorAll('[data-preset]'))button.addEventListener('click',()=>commitSpread(Math.round(Number(button.dataset.preset)*40)));
  get('run').addEventListener('click',()=>{running=!running;lastFrame=undefined;runState();});
  get('new').addEventListener('click',()=>restart());
  get('replay').addEventListener('click',()=>restart(true));
  get('use-min').addEventListener('click',()=>commitRate(row().optima[rank][0]));

  function animate(now) {
    if(running){
      if(lastFrame!==undefined) accumulator+=Math.min((now-lastFrame)/1000,.1)*Number(get('speed').value);
      while(accumulator>=checkpoint&&!trial.finished){trial.step();accumulator-=checkpoint;}
      renderLive();
      if(trial.finished){running=false;runState();}
      lastFrame=now;
    }
    requestAnimationFrame(animate);
  }
  rateSlider.value=sliderRate();
  rateSlider.setAttribute('aria-valuetext',format(rate));
  commitSpread(spreadIndex);
  // Build the first frame before replacing the schematic fallback.
  renderLive(); renderTheory();
  container.replaceChildren(root);
  renderLive(); renderTheory();
  new ResizeObserver(()=>{renderLive();renderTheory();}).observe(root);
  requestAnimationFrame(animate);
}

const container=document.querySelector('[data-demo-engine]');
if(container) initialize(container);

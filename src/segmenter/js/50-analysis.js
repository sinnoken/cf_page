/* ---------- analysis ---------- */
function cfg() {
  return {
    model: $('#cMode').value === 'full' ? 'eat' : 'yam',
    dev: $('#cDev').value,
    hop: $('#cMode').value === 'full' ? 'full' : 'std',
    fresh: $('#cFresh').checked,
    songs: parseInt($('#cSongs').value) || 0,
    tsp: PRM.tsp,
    pmin: Math.max(1, +$('#cMin').value || 20),
    pmax: Math.max(2, +$('#cMax').value || 30)
  };
}

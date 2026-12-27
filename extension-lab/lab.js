'use strict';
const $ = id => document.getElementById(id);
async function send(message) {
  try {
    const result = await chrome.runtime.sendMessage(message);
    $('result').textContent = result.error ?? `Hub ${result.connected ? 'connected' : 'offline'}; pending: ${result.pending}; lost: ${result.lost}.`;
  } catch {
    $('result').textContent = 'Lab worker unavailable.';
  }
}
$('connect').addEventListener('submit', event => {
  event.preventDefault();
  const auth = {sourceId:$('source').value.trim(),secret:$('secret').value.trim()};
  $('secret').value='';
  void send({kind:'connect',auth});
});
$('sample').onclick = () => void send({kind:'sample'});
$('status').onclick = () => void send({kind:'status'});

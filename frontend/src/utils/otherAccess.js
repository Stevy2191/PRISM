// "2 API keys and 1 Claude connection", or '' when there are none.
const count = (n, one) => (n ? `${n} ${one}${n === 1 ? '' : 's'}` : '');

export function otherAccessLabel({ apiKeys, claudeConnections }) {
  return [count(apiKeys, 'API key'), count(claudeConnections, 'Claude connection')].filter(Boolean).join(' and ');
}

import { useState } from 'react';

// Recovery codes, shown once.
export default function RecoveryCodes({ codes, onDone }) {
  const [copied, setCopied] = useState(false);
  const text = codes.join('\n');

  const copy = async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([`PRISM recovery codes. Each works once.\n\n${text}\n`], { type: 'text/plain' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'prism-recovery-codes.txt';
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-navy-500">Use one if you lose your phone. Each works once, and PRISM shows them only now.</p>
      <ul className="grid grid-cols-2 gap-x-6 gap-y-2 rounded-md border border-navy-100 p-4 text-center font-mono text-[15px] text-navy-900">
        {codes.map((code) => <li key={code}>{code}</li>)}
      </ul>
      <div className="grid grid-cols-2 gap-3">
        {/* The clipboard only exists over HTTPS. */}
        {navigator.clipboard && <button type="button" onClick={copy} className="btn-secondary h-11 justify-center">{copied ? 'Copied' : 'Copy'}</button>}
        <button type="button" onClick={download} className="btn-secondary h-11 justify-center">Download</button>
      </div>
      <button type="button" onClick={onDone} className="btn-primary h-11 w-full justify-center text-[15px]">I saved them</button>
    </div>
  );
}

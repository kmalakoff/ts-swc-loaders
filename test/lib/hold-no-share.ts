import { type ChildProcess, spawn } from 'child_process';

// Windows only: a handle opened without FILE_SHARE_DELETE (antivirus, editors). Node's own handles always share delete,
// so this is the one case that needs another program (as fs-remove-compat's test/lib/lock.ts does).
export function holdNoShare(path: string, callback: (holder: ChildProcess) => void): void {
  const script = `$f=[System.IO.File]::Open('${path}','Open','Read','Read'); Write-Output ready; $null=[Console]::In.ReadToEnd()`;
  const holder = spawn('powershell.exe', ['-NoProfile', '-Command', script]);
  holder.stdout.once('data', () => callback(holder));
}

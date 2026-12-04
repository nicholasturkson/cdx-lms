export interface CredentialSaveResult {
  status: 'saved' | 'unsupported' | 'blocked';
  message: string;
}

interface PasswordCredentialConstructorLike {
  new (data: {id: string; password: string; name?: string}): Credential;
}

export async function saveCredentialsToBrowserPasswordManager(params: {
  username: string;
  password: string;
  displayName?: string;
}): Promise<CredentialSaveResult> {
  const {username, password, displayName} = params;
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      status: 'unsupported',
      message: 'Browser credential storage is only available in a web browser.',
    };
  }

  const win = window as unknown as {PasswordCredential?: PasswordCredentialConstructorLike};
  const credsApi = navigator.credentials;

  if (!credsApi || typeof credsApi.store !== 'function' || typeof win.PasswordCredential !== 'function') {
    return {
      status: 'unsupported',
      message:
        'Chrome will prompt to save via standard form submit. Use the Sign In tab or export the Google Password Manager CSV.',
    };
  }

  try {
    const credential = new win.PasswordCredential({
      id: username.trim(),
      password,
      name: displayName?.trim() || username.trim(),
    });
    await credsApi.store(credential);
    return {
      status: 'saved',
      message: 'Credentials sent to your browser / Google Password Manager.',
    };
  } catch {
    return {
      status: 'blocked',
      message:
        'Embedded preview frames restrict direct PasswordCredential calls. Open the app URL directly in Chrome or use Export Google Password CSV.',
    };
  }
}

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function downloadGooglePasswordManagerCsv(
  entries: Array<{label: string; username: string; password: string}>,
): void {
  if (typeof window === 'undefined') return;
  const originUrl = `${window.location.origin}/`;
  const lines = [
    'name,url,username,password',
    ...entries.map((e) =>
      [
        escapeCsvCell(`Codex LMS — ${e.label}`),
        escapeCsvCell(originUrl),
        escapeCsvCell(e.username),
        escapeCsvCell(e.password),
      ].join(','),
    ),
  ];
  const blob = new Blob([lines.join('\n')], {type: 'text/csv;charset=utf-8'});
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'codex-lms-google-passwords.csv';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

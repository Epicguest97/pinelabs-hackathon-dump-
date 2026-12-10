import { useEffect, useState } from 'react';
import { api, ApiError, when } from '../api';
import { PageHead } from '../App';

interface Entry { id: string; at: string; actor: string; role: string; action: string; outcome: 'ALLOWED' | 'DENIED'; detail?: string }

export default function Audit() {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [error, setError] = useState<ApiError | null>(null);

  useEffect(() => {
    api<{ entries: Entry[] }>('/demo/audit').then((d) => setEntries(d.entries)).catch(setError);
  }, []);

  return (
    <>
      <PageHead title="Audit log">
        Logins, refunds, cancellations, acknowledgements and every refused request are recorded with who made them.
      </PageHead>
      {error && (
        <section className="panel denied">
          <h2>{error.status} · {error.message}</h2>
          <p>Only admins can read the audit log. This refusal has been added to it.</p>
        </section>
      )}
      {entries && (
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Outcome</th><th>Detail</th></tr></thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id}>
                  <td className="nowrap">{when(e.at)}</td>
                  <td>{e.actor} <span className={`role role-${e.role}`}>{e.role}</span></td>
                  <td><code>{e.action}</code></td>
                  <td><span className={`pill ${e.outcome === 'DENIED' ? 'dl-failed' : 'dl-delivered'}`}>{e.outcome.toLowerCase()}</span></td>
                  <td className="small">{e.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

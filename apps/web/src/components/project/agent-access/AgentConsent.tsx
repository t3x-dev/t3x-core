'use client';

import { ChevronDown, GitBranch, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';
import { T3XArt } from '@/components/art/T3XArt';
import { T3XLogo } from '@/components/layout/T3XMark';
import {
  type AttemptStatus,
  authorizationPage,
  type ConsentDecision,
  connectAgentPage,
  type DelegationConsent,
  type DelegationMode,
  delegationModeDetails,
  delegationModes,
  maxSelectedProjects,
  permittedModes,
  projectLabel,
  selectionLabel,
} from '@/domain/mcpDelegation';
import { getProjectIdRepoPath, repositoryAgentAccessHref } from '@/domain/project/repoPath';
import { useDelegationConsent } from '@/hooks/access/useMcpDelegations';
import s from './AgentAccessDemo.module.css';

const outcomes: Record<Exclude<AttemptStatus, 'pending'>, string> = {
  approved: 'Access approved. Return to your client to finish connecting.',
  cancelled: 'Authorization cancelled. Start a new connection in your client.',
  expired: 'This request expired. Start a new connection in your client.',
  token_issued:
    'Access approved and a token issued. Return to your client to check the connection.',
  spent_without_token: 'No token was issued. Start a new connection in your client.',
  code_expired: 'The authorization code expired. Start a new connection in your client.',
  closed: 'This request has ended. Start again in your client.',
};

export function AgentConsent() {
  const original = new URLSearchParams(useSearchParams().toString());
  // Only explicit choices made on this page can select a saved connection or change preview terms.
  for (const key of [
    'task',
    'projectId',
    'projects',
    'useSelection',
    'requestedMode',
    'days',
    'branchOnly',
  ])
    original.delete(key);
  const request = original.toString();
  return <ConsentRequest key={request} request={request} />;
}

function ConsentRequest({ request }: { request: string }) {
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [advanced, setAdvanced] = useState(false);
  const [notice, setNotice] = useState('');
  const [connected, setConnected] = useState(false);
  const params = new URLSearchParams(request);
  for (const [key, value] of Object.entries(choices)) if (value) params.set(key, value);
  const query = params.toString();
  const consent = useDelegationConsent(query);
  // Keep the form in place while a changed choice is checked. It cannot be approved until then.
  const shown =
    consent.data ??
    (!consent.error && consent.previous?.status === 'pending' ? consent.previous : undefined);
  const loginHref = `/login?${new URLSearchParams({ callbackUrl: `${authorizationPage}?${request}` })}`;
  function choose(key: string, value: string) {
    setNotice('');
    setChoices((previous) => {
      const next: Record<string, string> = { ...previous, [key]: value };
      // A new project or saved selection replaces the other one and any single-branch limit.
      const targets = ['projectId', 'projects', 'useSelection'];
      if (targets.includes(key)) {
        for (const other of targets) if (other !== key) delete next[other];
        delete next.branchOnly;
      }
      return next;
    });
  }
  return (
    <section aria-label="Agent authorization" className={s.entryPage}>
      <header className={s.topbar}>
        <span className={s.brand}>
          <T3XLogo />
        </span>
      </header>
      <div className={s.entry}>
        <div className={s.entryArt}>
          <T3XArt
            complete={connected || shown?.status === 'approved' || shown?.status === 'token_issued'}
          />
        </div>
        <div className={s.body}>
          {notice && <output className={s.scope}>{notice}</output>}
          {shown ? (
            shown.status === 'pending' ? (
              <ConsentCard
                consent={shown}
                checking={!consent.data}
                choices={choices}
                decide={consent.decide}
                onConnected={() => setConnected(true)}
                choose={choose}
                hasReference={params.has('preselection')}
                advanced={advanced}
                toggle={() => setAdvanced(!advanced)}
                refresh={(message) => {
                  setNotice(message);
                  consent.reload();
                }}
              />
            ) : (
              <article className={s.card}>
                <div className={s.content}>
                  <h1 className={s.title}>Authorization status</h1>
                  <output className={s.description}>{outcomes[shown.status]}</output>
                </div>
              </article>
            )
          ) : consent.error ? (
            <article className={s.card}>
              <div className={s.content}>
                <h1 className={s.title}>Unable to open this request</h1>
                <p role="alert" className={s.description}>
                  {consent.error}
                </p>
                {consent.loginRequired ? (
                  <Link className={s.primary} href={loginHref}>
                    Sign in to continue
                  </Link>
                ) : (
                  <Link className={s.primary} href={connectAgentPage}>
                    Check connection settings
                  </Link>
                )}
                <button
                  type="button"
                  className={s.secondary}
                  onClick={Object.keys(choices).length ? () => setChoices({}) : consent.reload}
                >
                  {Object.keys(choices).length ? 'Reset selection' : 'Try again'}
                </button>
              </div>
            </article>
          ) : (
            <output>Loading the authorization preview…</output>
          )}
        </div>
      </div>
    </section>
  );
}

function ConsentCard({
  consent,
  checking,
  choices,
  decide,
  onConnected,
  choose,
  hasReference,
  advanced,
  toggle,
  refresh,
}: {
  consent: DelegationConsent;
  checking: boolean;
  choices: Record<string, string>;
  decide: ReturnType<typeof useDelegationConsent>['decide'];
  onConnected: () => void;
  choose: (key: string, value: string) => void;
  hasReference: boolean;
  advanced: boolean;
  toggle: () => void;
  refresh: (message: string) => void;
}) {
  const { clientName, selected, several, mode, branchOnly, days, previewVersion } = consent;
  const target = selected ?? several;
  const selectedSuggestion = choices.useSelection || '';
  const shownMode = checking ? ((choices.requestedMode as DelegationMode) ?? mode) : mode;
  const shownProject = checking ? (choices.projectId ?? selected?.id) : selected?.id;
  const actionName = useId();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  async function finish(decision: ConsentDecision['decision']) {
    if (checking || !previewVersion || sending.current || (decision === 'approve' && !target))
      return;
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await decide({
        decision,
        previewVersion,
        ...(selected && { projectId: selected.id, branch: selected.branch, branchOnly }),
        ...(several && {
          projects: several.all ? ('all' as const) : several.projects.map((item) => item.id),
        }),
        days,
        mode,
      });
      if (!active.current) return;
      const destination = new URL(result.redirectTo);
      if (!['https:', 'http:'].includes(destination.protocol))
        throw new Error('T3X returned an invalid client callback.');
      if (decision === 'approve') onConnected();
      window.location.assign(destination.href);
    } catch (cause) {
      if (!active.current) return;
      const code = cause instanceof Error && 'code' in cause ? cause.code : null;
      if (code === 'UNAUTHENTICATED') {
        refresh('Your session changed. Sign in to review this request.');
        return;
      }
      if (code === 'PREVIEW_CONFLICT' || code === 'DELEGATION_UNAVAILABLE') {
        refresh('The request changed. Review the latest authorization status and permissions.');
        return;
      }
      setError(cause instanceof Error ? cause.message : 'The request could not be completed.');
      sending.current = false;
      setBusy(false);
    }
  }
  const projectName = selected && projectLabel(selected.name, consent.repositories);
  function change(key: string, value: string) {
    setError('');
    choose(key, value);
  }
  return (
    <>
      <article className={s.card} aria-busy={checking}>
        <div className={s.content}>
          <h1 className={s.title}>Connect {clientName} to T3X</h1>
          <p className={s.description}>Signed in as {consent.account.name || consent.account.id}</p>
          <div className={s.requestContext}>
            {!hasReference && (consent.preselections.length > 0 || selectedSuggestion) && (
              <label className={s.field}>
                Use this saved selection
                <select
                  className={s.select}
                  disabled={busy}
                  value={selectedSuggestion}
                  onChange={(e) => change('useSelection', e.target.value)}
                >
                  <option value="">Continue without a saved selection</option>
                  {consent.preselections.map((item) => (
                    <option key={item.id} value={item.id}>
                      {projectLabel(item.repository, consent.repositories)} · {item.branch} ·{' '}
                      {selectionLabel(item.id)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {consent.repositoryLocked && selected ? (
              <dl>
                <div>
                  <dt>Project</dt>
                  <dd>{projectName}</dd>
                </div>
              </dl>
            ) : consent.severalAllowed ? (
              <ProjectPicker
                clientName={clientName}
                repositories={consent.repositories}
                choices={choices}
                disabled={busy}
                choose={change}
              />
            ) : (
              <label className={s.question}>
                Which project?
                <select
                  className={s.select}
                  disabled={busy}
                  value={shownProject ?? ''}
                  onChange={(e) => change('projectId', e.target.value)}
                >
                  <option value="">Choose a project…</option>
                  {consent.repositories.map((repo) => (
                    <option key={repo.id} value={repo.id}>
                      {projectLabel(repo.name, consent.repositories)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {!target && consent.repositories.length === 0 && (
              <p className={s.statusText}>You have no projects you can connect yet.</p>
            )}
          </div>
          <fieldset className={s.actions} disabled={busy}>
            <legend>What can {clientName} do?</legend>
            {permittedModes(consent.scope).map((action) => (
              <label key={action} className={s.action}>
                <input
                  type="radio"
                  name={actionName}
                  value={action}
                  checked={shownMode === action}
                  aria-describedby={`${actionName}-${action}`}
                  onChange={() => change('requestedMode', action)}
                />
                <span>{delegationModes[action]}</span>
                {action === 'prepare' && <span className={s.recommended}>Recommended</span>}
                <small id={`${actionName}-${action}`}>{delegationModeDetails[action]}</small>
              </label>
            ))}
          </fieldset>
          {target && (
            <>
              <div className={s.scope}>
                {checking ? (
                  <output>Checking this access…</output>
                ) : (
                  <>
                    {selected && (
                      <span className={s.branch}>
                        <GitBranch size={16} aria-hidden="true" />
                        {mode === 'read' ? (
                          'Read only'
                        ) : branchOnly ? (
                          <>
                            Changes only on <code>{selected.branch}</code>
                          </>
                        ) : (
                          <>
                            All branches · Rules for <code>{selected.branch}</code>
                          </>
                        )}
                      </span>
                    )}
                    <span>
                      {target.detail}
                      {mode !== 'read' && selected?.readinessDetail && (
                        <> {selected.readinessDetail}</>
                      )}
                    </span>
                  </>
                )}
              </div>
              {consent.priorGrant && !checking && (
                <p role="note" className={s.description}>
                  This replaces {consent.priorGrant.clientName}’s existing access
                  {consent.priorGrant.wider ? '' : ` to ${projectName}`}. Other devices using that
                  access will need to reconnect.
                </p>
              )}
              <details className={s.advanced} open={advanced}>
                <summary
                  onClick={(e) => {
                    e.preventDefault();
                    toggle();
                  }}
                >
                  Advanced settings <ChevronDown size={15} aria-hidden="true" />
                </summary>
                <div className={s.fields}>
                  <label>
                    Access duration
                    <select
                      disabled={busy}
                      value={(checking && choices.days) || days}
                      onChange={(e) => change('days', e.target.value)}
                    >
                      {[1, 7, 30].map((day) => (
                        <option key={day} value={day}>
                          {day} {day === 1 ? 'day' : 'days'}
                        </option>
                      ))}
                    </select>
                  </label>
                  {selected && (
                    <label>
                      Writable branches
                      <select
                        disabled={busy || shownMode === 'read'}
                        value={
                          shownMode === 'read'
                            ? 'none'
                            : (
                                  checking && choices.branchOnly
                                    ? choices.branchOnly === 'true'
                                    : branchOnly
                                )
                              ? 'current'
                              : 'all'
                        }
                        onChange={(e) => change('branchOnly', String(e.target.value === 'current'))}
                      >
                        {shownMode === 'read' && <option value="none">No writable branches</option>}
                        <option value="all">All branches, subject to their rules</option>
                        <option value="current">Only {selected.branch}</option>
                      </select>
                    </label>
                  )}
                </div>
              </details>
            </>
          )}
          {error && (
            <p role="alert" className={s.statusText}>
              {error}
            </p>
          )}
        </div>
        <div className={s.footer}>
          <span className={s.duration}>
            Access lasts {days} {days === 1 ? 'day' : 'days'}
          </span>
          <button
            type="button"
            className={s.secondary}
            disabled={busy || checking || !previewVersion}
            onClick={() => void finish('cancel')}
          >
            Cancel
          </button>
          <button
            type="button"
            className={s.primary}
            disabled={
              busy || checking || !previewVersion || !target || selected?.outcome === 'unknown'
            }
            onClick={() => void finish('approve')}
          >
            {busy ? 'Connecting…' : 'Connect'}
          </button>
        </div>
      </article>
      {selected && (
        <p className={s.note}>
          <ShieldCheck size={15} aria-hidden="true" />
          <Link
            href={repositoryAgentAccessHref(getProjectIdRepoPath(selected.id), selected.branch)}
          >
            You can change or remove this access in project settings
          </Link>
        </p>
      )}
      {several && (
        <p className={s.note}>
          <ShieldCheck size={15} aria-hidden="true" />
          <Link href={connectAgentPage}>You can disconnect {clientName} in settings</Link>
        </p>
      )}
    </>
  );
}

function ProjectPicker({
  clientName,
  repositories,
  choices,
  disabled,
  choose,
}: {
  clientName: string;
  choices: Record<string, string>;
  repositories: DelegationConsent['repositories'];
  disabled: boolean;
  choose: (key: string, value: string) => void;
}) {
  const all = choices.projects === 'all';
  const picked = all
    ? []
    : (choices.projectId || choices.projects || '').split(',').filter(Boolean);
  const [filter, setFilter] = useState('');
  const name = useId();
  function pick(next: string[]) {
    // One project keeps its own branch rules and settings. More are connected together.
    if (next.length === 1) choose('projectId', next[0]);
    else choose('projects', next.join(','));
  }
  const search = filter.trim().toLowerCase();
  const shown = repositories.filter((item) => item.name.toLowerCase().includes(search));
  return (
    <fieldset className={s.actions} disabled={disabled}>
      <legend>Which projects can {clientName} use?</legend>
      <label className={s.action}>
        <input
          type="radio"
          name={name}
          checked={all}
          aria-describedby={`${name}-all`}
          onChange={() => choose('projects', 'all')}
        />
        <span>All my projects</span>
        <small id={`${name}-all`}>Every project you manage, including ones you add later.</small>
      </label>
      <label className={s.action}>
        <input
          type="radio"
          name={name}
          checked={!all}
          aria-describedby={`${name}-some`}
          onChange={() => pick([])}
        />
        <span>Selected projects</span>
        <small id={`${name}-some`}>
          {picked.length ? `${picked.length} selected` : 'Only the projects you choose.'}
        </small>
      </label>
      {!all && repositories.length > 0 && (
        <div className={s.projects}>
          {repositories.length > 8 && (
            <input
              type="search"
              className={s.select}
              aria-label="Find a project"
              placeholder="Find a project"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            />
          )}
          <ul aria-label="Projects">
            {shown.map((item) => (
              <li key={item.id}>
                <label>
                  <input
                    type="checkbox"
                    checked={picked.includes(item.id)}
                    disabled={!picked.includes(item.id) && picked.length >= maxSelectedProjects}
                    onChange={(event) =>
                      pick(
                        event.target.checked
                          ? [...picked, item.id]
                          : picked.filter((id) => id !== item.id)
                      )
                    }
                  />
                  {projectLabel(item.name, repositories)}
                </label>
              </li>
            ))}
          </ul>
          {!shown.length && <p className={s.statusText}>No project matches.</p>}
          {picked.length >= maxSelectedProjects && (
            <p className={s.statusText}>
              You can choose up to {maxSelectedProjects} projects, or all of them.
            </p>
          )}
        </div>
      )}
    </fieldset>
  );
}

import { useId, useState } from 'react';
import { T3XArt } from '@/components/art/T3XArt';
import { useAccountPlan, useUpgradeAction } from '@/components/settings/accountPlan';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import type { useDesignPage } from '@/hooks/commits/useDesignPage';
import { useAvailableModels } from '@/hooks/shared/useAvailableModels';
import { RowAction, ShareCard, ShareRow } from './ShareRow';
import styles from './ShareRow.module.css';

/** T3X's own AI designs the page. With plans, that is part of a paid one. */
export function DesignByT3X({
  design: { working, problem, start },
  open,
  onToggle,
}: {
  design: ReturnType<typeof useDesignPage>;
  open: boolean;
  onToggle: () => void;
}) {
  const plan = useAccountPlan();
  const upgrade = useUpgradeAction();
  const offered = plan === null || plan?.paid === true;
  const { providers } = useAvailableModels(offered);
  const [wishes, setWishes] = useState('');
  const [choice, setChoice] = useState(AUTO);
  const id = useId();
  // The plan is not known yet, or nobody can buy a better one.
  if (plan === undefined || (plan && !plan.paid && !upgrade)) return null;
  if (plan && !plan.paid)
    return (
      <ShareCard title="Design with T3X">
        <ShareRow icon={<Art />} name="T3X Pro" brief="Let T3X design it" action={upgrade} />
      </ShareCard>
    );
  const chosen = providers
    .flatMap(({ name, models }) =>
      models.map((model) => ({ name, id: model.id, label: model.label }))
    )
    .find((model) => modelReference(model.name, model.id) === choice);
  return (
    <ShareCard title="Design with T3X">
      <ShareRow
        icon={<Art working={working} />}
        name={
          plan ? (
            <>
              T3X <Badge variant="outline">{plan.name}</Badge>
            </>
          ) : (
            'T3X'
          )
        }
        brief={
          working ? (
            <output>Designing…</output>
          ) : problem ? (
            <span role="alert">{problem}</span>
          ) : chosen ? (
            chosen.label
          ) : plan ? (
            'Let T3X design it'
          ) : (
            'Uses your AI key'
          )
        }
        action={
          <RowAction
            aria-label="Design this page"
            disabled={working}
            onClick={() =>
              void start({
                wishes: wishes.trim() || undefined,
                model: chosen ? choice : undefined,
              })
            }
          >
            {problem ? 'Try again' : 'Design'}
          </RowAction>
        }
        open={open}
        onToggle={onToggle}
      >
        {working ? (
          <p>This can take two minutes. You can close Share, and the design will wait here.</p>
        ) : (
          <>
            {providers.length ? (
              <>
                <label htmlFor={`${id}-model`}>Model</label>
                <Select value={chosen ? choice : AUTO} onValueChange={setChoice}>
                  <SelectTrigger id={`${id}-model`} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={AUTO}>Auto</SelectItem>
                    {providers.map(({ name, label, models }) => (
                      <SelectGroup key={name}>
                        {name === MANAGED ? null : <SelectLabel>{label}</SelectLabel>}
                        {models.map((model) => (
                          <SelectItem key={model.id} value={modelReference(name, model.id)}>
                            {model.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    ))}
                  </SelectContent>
                </Select>
              </>
            ) : null}
            <label htmlFor={id}>Any wishes?</label>
            <Textarea
              id={id}
              rows={2}
              maxLength={500}
              value={wishes}
              onChange={(event) => setWishes(event.target.value)}
              placeholder="Calm, with a timeline"
            />
          </>
        )}
      </ShareRow>
    </ShareCard>
  );
}

const AUTO = 'auto';
const MANAGED = 'managed';
/** A hosted T3X names its models itself. On a person's own T3X the provider comes first. */
const modelReference = (provider: string, model: string) =>
  provider === MANAGED ? model : `${provider}:${model}`;

/** The bright block goes home while T3X works. */
function Art({ working = false }: { working?: boolean }) {
  return (
    <span className={styles.art}>
      <T3XArt complete={working} />
    </span>
  );
}

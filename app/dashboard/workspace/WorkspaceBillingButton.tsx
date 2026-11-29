'use client';

import { apiFetch } from '@/lib/api/client';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { workspaceBillingEnabled } from '@/lib/featureFlags';
import { FOUNDERS_EMAIL } from '@/lib/marketing/legal';

export function WorkspaceBillingButton({ workspaceId }: { workspaceId: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function startCheckout() {
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch('/api/stripe/workspace-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) {
        setError(data.error || 'Checkout failed');
        return;
      }
      window.location.href = data.url as string;
    } catch {
      setError('Network error');
    } finally {
      setBusy(false);
    }
  }

  // Online checkout is off: point people at a human instead of a dead button.
  if (!workspaceBillingEnabled()) {
    return (
      <Button asChild>
        <a href={`mailto:${FOUNDERS_EMAIL}?subject=${encodeURIComponent('Keep teaching on SOL')}`}>
          Contact SOL to keep teaching
        </a>
      </Button>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <Button type="button" onClick={startCheckout} disabled={busy}>
        {busy ? 'Redirecting…' : 'Complete billing with Stripe'}
      </Button>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
    </div>
  );
}

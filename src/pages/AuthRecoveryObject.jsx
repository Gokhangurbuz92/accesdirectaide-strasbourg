import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import SEO from '@/components/SEO';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { getCsrfHeaders } from '@/lib/csrf';
import { useT } from '@/i18n';

/**
 * B11-A — « Ce n'est pas moi »: the page the e-mail to the CURRENT address of an account under assisted recovery links to. Nothing happens on opening
 * (a mail scanner that fetches the link does not object); the person confirms with the button, and the server rejects the open request. The page never
 * shows anything about the request (no address, no date, no name).
 */
export default function AuthRecoveryObject() {
  const { t } = useT('account');
  const [searchParams] = useSearchParams();
  const token = String(searchParams.get('token') || '').trim();
  const [state, setState] = useState(token ? 'ready' : 'invalid');
  const [loading, setLoading] = useState(false);

  async function object() {
    setLoading(true);
    try {
      const res = await fetch('/api/auth/recovery-object', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', ...getCsrfHeaders() },
        body: JSON.stringify({ token }),
      });
      setState(res.ok ? 'done' : res.status === 400 ? 'invalid' : res.status === 429 ? 'too_many' : 'error');
    } catch {
      setState('error');
    } finally {
      setLoading(false);
    }
  }

  const message = {
    done: t('account:recovery_object.done', 'C’est noté : la demande de récupération est annulée. Votre compte garde son adresse. Si vous pensez que quelqu’un essaie de prendre votre compte, changez votre mot de passe et contactez-nous.'),
    invalid: t('account:recovery_object.invalid', 'Ce lien n’est plus valable : il a déjà servi ou il a expiré. Si vous pensez que quelqu’un essaie de prendre votre compte, contactez-nous.'),
    too_many: t('account:errors.too_many', 'Trop de demandes : réessayez dans quelques minutes.'),
    error: t('account:recovery_object.error', 'Votre opposition n’a pas pu être enregistrée : réessayez dans quelques minutes, ou contactez-nous.'),
  }[state];

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <SEO
        title={t('account:recovery_object.seo_title', 'Opposition à une récupération de compte')}
        description={t('account:recovery_object.seo_description', 'Annulez une demande de récupération de votre compte que vous n’avez pas faite.')}
        path="/auth/recovery-object"
        noindex={true}
      />
      <Card className="w-full max-w-lg">
        <CardHeader>
          <CardTitle as="h1">{t('account:recovery_object.title', 'Ce n’est pas moi')}</CardTitle>
          <CardDescription>{t('account:recovery_object.intro', 'Une demande de récupération de votre compte a été enregistrée par AccesDirectAide. Si vous ne l’avez pas faite, confirmez ci-dessous : elle sera annulée et votre compte gardera son adresse.')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {message ? (
            <Alert data-testid={`recovery-object-${state}`}>
              <AlertDescription>{message}</AlertDescription>
            </Alert>
          ) : null}
          {state === 'ready' ? (
            <Button type="button" onClick={object} disabled={loading} data-testid="recovery-object-confirm">
              {loading ? t('account:recovery_object.sending', 'Envoi…') : t('account:recovery_object.confirm', 'Ce n’est pas moi : annuler la demande')}
            </Button>
          ) : null}
          <div className="flex flex-wrap gap-3 text-sm">
            <Link className="text-blue-700 hover:underline" to="/auth/login">
              {t('account:nav.back_login', 'Retour à la connexion')}
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

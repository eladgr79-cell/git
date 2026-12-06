import { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  FileText,
  KeyRound,
  LockKeyhole,
  Mic,
  Monitor,
  MousePointer2,
  ShieldCheck,
  Sparkles
} from 'lucide-react';
import GlassSurface from './GlassSurface';

type OnboardingWizardProps = {
  configured: boolean;
  onSaveApiKey: (key: string) => Promise<void>;
  onComplete: () => Promise<void>;
};

type Step = 'welcome' | 'api-key' | 'access' | 'ready';

const accessItems = [
  {
    icon: FileText,
    title: 'קבצים מקומיים',
    detail: 'אפשר להציג שמות של קבצים אחרונים בתיקיות המסמכים, ההורדות ושולחן העבודה.'
  },
  {
    icon: Monitor,
    title: 'מסך וחלונות',
    detail: 'צילום מסך מתבצע רק אחרי אישור מפורש, לשימוש חד־פעמי.'
  },
  {
    icon: MousePointer2,
    title: 'פעולות במחשב',
    detail: 'פתיחת קבצים ואפליקציות, לוח, עכבר, מקלדת ופקודות דורשים אישור לפני ביצוע.'
  }
];

export default function OnboardingWizard({ configured, onSaveApiKey, onComplete }: OnboardingWizardProps) {
  const [requiresApiKey] = useState(() => !configured);
  const [step, setStep] = useState<Step>('welcome');
  const [apiKey, setApiKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [micReady, setMicReady] = useState(false);
  const [checkingMic, setCheckingMic] = useState(false);
  const [accessAcknowledged, setAccessAcknowledged] = useState(false);

  const steps: Step[] = ['welcome', ...(requiresApiKey ? ['api-key' as const] : []), 'access', 'ready'];
  const stepIndex = steps.indexOf(step);
  const goBack = () => setStep(steps[Math.max(0, stepIndex - 1)]);

  const saveKeyAndContinue = async () => {
    const key = apiKey.trim();
    if (!key) {
      setError('צריך להזין מפתח API כדי להמשיך.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      await onSaveApiKey(key);
      setApiKey('');
      setStep('access');
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'שמירת המפתח נכשלה. אפשר לנסות שוב.');
    } finally {
      setSaving(false);
    }
  };

  const checkMicrophone = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('בדיקת מיקרופון אינה נתמכת במכשיר הזה. אפשר להמשיך ולבדוק אותו בהמשך.');
      return;
    }

    setCheckingMic(true);
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach(track => track.stop());
      setMicReady(true);
    } catch {
      setError('לא התקבלה הרשאת מיקרופון. אפשר לאשר אותה בהגדרות המערכת ולנסות שוב.');
    } finally {
      setCheckingMic(false);
    }
  };

  const finish = async () => {
    setSaving(true);
    setError('');
    try {
      await onComplete();
    } catch (finishError) {
      setError(finishError instanceof Error ? finishError.message : 'לא ניתן לשמור את ההגדרה. נסה שוב.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="onboarding-backdrop" role="dialog" aria-modal="true" aria-labelledby="onboarding-title">
      <GlassSurface className="onboarding-window" width="min(760px, calc(100vw - 36px))" height="auto" borderRadius={30}>
        <div className="onboarding-content" dir="rtl">
          <div className="onboarding-topline">
            <div className="onboarding-brand">
              <span className="onboarding-mark">G</span>
              <span>GIT<small>PERSONAL AI</small></span>
            </div>
            <span className="onboarding-step-count">{stepIndex + 1} / {steps.length}</span>
          </div>

          <div className="onboarding-progress" aria-label={`שלב ${stepIndex + 1} מתוך ${steps.length}`}>
            {steps.map((item, index) => (
              <span className={index <= stepIndex ? 'progress-segment complete' : 'progress-segment'} key={item} />
            ))}
          </div>

          {step === 'welcome' && (
            <section className="onboarding-page welcome-page">
              <div className="welcome-visual" aria-hidden="true">
                <span className="welcome-glow" />
                <span className="welcome-orbit orbit-a" />
                <span className="welcome-orbit orbit-b" />
                <span className="welcome-core"><Sparkles size={30} /></span>
              </div>
              <span className="onboarding-eyebrow"><Sparkles size={14} /> סביבת העבודה שלך, בגרסה חדשה</span>
              <h1 id="onboarding-title">שלום, אני GIT.</h1>
              <p className="onboarding-lead">עוזר אישי למחשב שלך. בואו נכין אותו יחד — זה ייקח רק רגע.</p>
              <div className="welcome-highlights">
                <span><Mic size={16} /> קול ושיחה</span>
                <span><Monitor size={16} /> כלים למחשב</span>
                <span><LockKeyhole size={16} /> שליטה שלך</span>
              </div>
            </section>
          )}

          {step === 'api-key' && (
            <section className="onboarding-page key-page">
              <div className="page-icon"><KeyRound size={23} /></div>
              <span className="onboarding-eyebrow">שלב 1 · חיבור פרטי</span>
              <h1 id="onboarding-title">מחברים את Gemini</h1>
              <p className="onboarding-lead">מפתח ה־API מאפשר ל־GIT לענות ולבצע את הבקשות שלך. שומרים אותו מוצפן במכשיר הזה, פעם אחת בלבד.</p>
              <label className="onboarding-label" htmlFor="onboarding-api-key">מפתח API של Google Gemini</label>
              <input
                autoFocus
                id="onboarding-api-key"
                className="onboarding-key-input"
                type="password"
                autoComplete="new-password"
                value={apiKey}
                onChange={event => { setApiKey(event.target.value); setError(''); }}
                onKeyDown={event => { if (event.key === 'Enter' && !saving) void saveKeyAndContinue(); }}
                placeholder="הדבק כאן את מפתח ה־API"
              />
              <p className="onboarding-note"><ShieldCheck size={14} /> המפתח לא נשמר בקוד ולא נשלח לשום מקום מלבד Google בעת בקשת AI.</p>
              <a className="onboarding-link" href="https://aistudio.google.com/app/apikey" target="_blank" rel="noreferrer">יצירת מפתח ב־Google AI Studio</a>
            </section>
          )}

          {step === 'access' && (
            <section className="onboarding-page access-page">
              <div className="page-icon"><ShieldCheck size={23} /></div>
              <span className="onboarding-eyebrow">שלב {requiresApiKey ? '2' : '1'} · אתה בשליטה</span>
              <h1 id="onboarding-title">גישה ברורה. אישור שלך.</h1>
              <p className="onboarding-lead">GIT מקבל גישה רק ליכולות שנחוצות לו, ופעולות רגישות נשארות באישור שלך.</p>
              <div className="access-list">
                {accessItems.map(({ icon: Icon, title, detail }) => (
                  <article className="access-item" key={title}>
                    <span className="access-icon"><Icon size={17} /></span>
                    <div><h2>{title}</h2><p>{detail}</p></div>
                    <Check size={15} className="access-check" />
                  </article>
                ))}
              </div>
              <button className={`mic-check ${micReady ? 'checked' : ''}`} onClick={() => void checkMicrophone()} disabled={checkingMic}>
                {micReady ? <CheckCircle2 size={17} /> : <Mic size={17} />}
                {checkingMic ? 'בודק הרשאת מיקרופון…' : micReady ? 'המיקרופון מוכן' : 'בדיקת מיקרופון (אפשר גם בהמשך)'}
              </button>
              <label className="access-consent">
                <input type="checkbox" checked={accessAcknowledged} onChange={event => setAccessAcknowledged(event.target.checked)} />
                <span>הבנתי את סוגי הגישה ואת בקשות האישור שיופיעו בזמן שימוש.</span>
              </label>
            </section>
          )}

          {step === 'ready' && (
            <section className="onboarding-page ready-page">
              <div className="ready-icon"><CheckCircle2 size={32} /></div>
              <span className="onboarding-eyebrow">עוד רגע מתחילים</span>
              <h1 id="onboarding-title">המקום שלך מוכן.</h1>
              <p className="onboarding-lead">אפשר לדבר עם GIT, להקליד בקשה או לפתוח את ההגדרות בכל רגע.</p>
              <div className="ready-security"><LockKeyhole size={17} /><span>המפתח נשמר במכשיר וניתן להחלפה בהגדרות.</span></div>
            </section>
          )}

          {error && <p className="onboarding-error" role="alert">{error}</p>}

          <footer className="onboarding-footer">
            {step !== 'welcome' && step !== 'ready'
              ? <button className="onboarding-back" onClick={goBack} disabled={saving}><ArrowRight size={16} /> חזרה</button>
              : <span />}
            {step === 'welcome' && (
              <button className="onboarding-primary" onClick={() => setStep(requiresApiKey ? 'api-key' : 'access')}>
                בואו נתחיל <ArrowLeft size={17} />
              </button>
            )}
            {step === 'api-key' && (
              <button className="onboarding-primary" disabled={saving || !apiKey.trim()} onClick={() => void saveKeyAndContinue()}>
                {saving ? 'שומר בצורה מאובטחת…' : 'שמירה והמשך'} <ArrowLeft size={17} />
              </button>
            )}
            {step === 'access' && (
              <button className="onboarding-primary" disabled={!accessAcknowledged} onClick={() => { setError(''); setStep('ready'); }}>
                ברור, ממשיכים <ArrowLeft size={17} />
              </button>
            )}
            {step === 'ready' && (
              <button className="onboarding-primary" disabled={saving} onClick={() => void finish()}>
                {saving ? 'מסיים…' : 'כניסה ל־GIT'} <ArrowLeft size={17} />
              </button>
            )}
          </footer>
        </div>
      </GlassSurface>
    </div>
  );
}

import { play, unlockAudio } from './audio';

const sections: { title: string; body: string }[] = [
  {
    title: '成績の保存',
    body: '成績と設定は、この端末のブラウザ内にだけ保存します。ブラウザの都合で消えることがあり、ホーム画面に追加した版には引き継がれない場合があります。',
  },
  {
    title: 'アクセス解析',
    body: '利用状況の把握のため Cloudflare Web Analytics を使います。Cookie は使わず、名前やメールアドレスなどの入力も求めません。',
  },
  {
    title: 'フォント',
    body: 'Yuji Syuku / Noto Sans JP / Righteous（いずれも SIL Open Font License 1.1）。',
  },
];

export function AboutScreen({ onClose }: { onClose: () => void }) {
  return (
    <div className="screen arena-backdrop">
      <div className="arcade-panel about-panel">
        <div className="panel-head">
          <h2>このアプリについて</h2>
          <span className="panel-en">ABOUT</span>
        </div>
        <dl className="about-body">
          {sections.map((section) => (
            <div key={section.title}>
              <dt>{section.title}</dt>
              <dd>{section.body}</dd>
            </div>
          ))}
        </dl>
        <div className="panel-foot">
          <button
            className="button primary"
            onClick={() => {
              unlockAudio();
              play('uiClick');
              onClose();
            }}
          >
            もどる
          </button>
        </div>
      </div>
    </div>
  );
}

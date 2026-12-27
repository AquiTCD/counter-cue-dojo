import { useState } from 'react';
import { clearRecords } from '../storage';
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
    title: 'ご意見・不具合報告',
    body: 'リンク先は Google フォームです。そこに入力した内容は Google に送信されます。',
  },
  {
    title: '広告',
    body: '結果画面の「PR」は楽天アフィリエイトのリンクです。リンク先の楽天市場では、Cookie などが使われます。',
  },
  {
    title: 'フォント',
    body: 'Yuji Syuku / Noto Sans JP / Righteous（いずれも SIL Open Font License 1.1）。',
  },
];

export function AboutScreen({ onClose }: { onClose: () => void }) {
  // Deleting cannot be undone, so it takes a second, separate press.
  const [asking, setAsking] = useState(false);
  const [status, setStatus] = useState('');
  const press = (action: () => void) => () => {
    unlockAudio();
    play('uiClick');
    action();
  };
  const remove = () => {
    setAsking(false);
    setStatus(clearRecords(window.localStorage) ? '削除しました' : '削除できませんでした');
  };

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
        <div className="panel-foot row">
          {asking ? (
            <>
              <button className="button subtle" onClick={press(() => setAsking(false))}>
                やめる
              </button>
              <button className="button subtle danger" onClick={press(remove)}>
                削除する
              </button>
              <span className="copy-status" role="status">
                成績と推移がすべて消えます
              </span>
            </>
          ) : (
            <>
              <button
                className="button subtle"
                onClick={press(() => {
                  setStatus('');
                  setAsking(true);
                })}
              >
                稽古の記録を削除
              </button>
              <button className="button primary" onClick={press(onClose)}>
                もどる
              </button>
              <span className="copy-status" role="status">
                {status}
              </span>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

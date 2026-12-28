import { useEffect, useRef, useState } from 'react';
import { api, socket } from './api.js';

function Log({ text }) {
  const box = useRef(null);
  const following = useRef(true);

  // Keep the newest line in view unless the user scrolled up
  useEffect(() => {
    if (following.current) box.current.scrollTop = box.current.scrollHeight;
  }, [text]);

  function onScroll({ target }) {
    following.current = target.scrollHeight - target.scrollTop - target.clientHeight < 20;
  }

  return <pre className="log" ref={box} onScroll={onScroll} tabIndex={0}>{text}</pre>;
}

export function BuildLog({ deploymentId }) {
  const [lines, setLines] = useState(new Map());

  useEffect(() => {
    // Lines are keyed by id, so one that arrives both ways only shows up once
    const add = (rows) =>
      setLines((old) => new Map([...old, ...rows.map((row) => [row.id, row.line])].sort(([a], [b]) => a - b)));
    const onLog = (row) => {
      if (row.deployment_id === deploymentId) add([row]);
    };
    // Subscribe before loading the saved lines, otherwise the ones in between get lost
    const watch = () =>
      socket.emit('watch', deploymentId, () =>
        api('GET', `/deployments/${deploymentId}/logs`).then(add, console.error),
      );

    socket.on('log', onLog);
    socket.on('connect', watch);
    if (socket.connected) watch();
    return () => {
      socket.off('log', onLog);
      socket.off('connect', watch);
      socket.emit('unwatch', deploymentId);
    };
  }, [deploymentId]);

  return <Log text={[...lines.values()].join('\n')} />;
}

export function AppLog({ appId }) {
  const [text, setText] = useState('');

  useEffect(() => {
    const load = () =>
      api('GET', `/apps/${appId}/logs`).then((logs) => setText(logs || 'No output yet.'), (err) => setText(err.message));
    load();
    const timer = setInterval(load, 3000);
    return () => clearInterval(timer);
  }, [appId]);

  return <Log text={text} />;
}

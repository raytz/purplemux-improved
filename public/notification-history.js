(() => {
  const channelName = 'purplemux-notification-history';
  const transact = async (entry) => {
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open(channelName, 1);
      request.onupgradeneeded = () => request.result.createObjectStore('history');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise((resolve, reject) => {
        const transaction = database.transaction('history', entry ? 'readwrite' : 'readonly');
        const store = transaction.objectStore('history');
        const request = store.get('recent');
        let entries;
        request.onsuccess = () => {
          entries = request.result ?? [];
          if (entry && !entries.some((item) => item.id === entry.id)) {
            entries = [entry, ...entries].sort((first, second) => second.sentAt - first.sentAt).slice(0, 100);
            store.put(entries, 'recent');
          }
        };
        transaction.oncomplete = () => resolve(entries);
        transaction.onabort = () => reject(transaction.error);
      });
    } finally {
      database.close();
    }
  };
  const save = async (entry) => {
    await transact(entry);
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(channelName);
      channel.postMessage('updated');
      channel.close();
    }
  };
  const history = { read: () => transact(), save, channelName };
  if (typeof module !== 'undefined') module.exports = history;
  else self.notificationHistory = history;
})();

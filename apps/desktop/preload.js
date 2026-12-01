// Só estas três funções chegam à página (ver apps/web/components/desktop.tsx).
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("aeromi", {
  addPhotos: (projectId, projectName) => ipcRenderer.invoke("add-photos", projectId, projectName),
  openFolder: (target) => ipcRenderer.invoke("open-folder", target),
  onImportProgress: (callback) => {
    const listener = (_event, progress) => callback(progress);
    ipcRenderer.on("import-progress", listener);
    return () => { ipcRenderer.removeListener("import-progress", listener); };
  },
});

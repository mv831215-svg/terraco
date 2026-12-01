// Só estas funções chegam à página (ver apps/web/components/desktop.tsx).
const { contextBridge, ipcRenderer } = require("electron");

const on = (channel) => (callback) => {
  const listener = (_event, progress) => callback(progress);
  ipcRenderer.on(channel, listener);
  return () => { ipcRenderer.removeListener(channel, listener); };
};

contextBridge.exposeInMainWorld("aeromi", {
  addPhotos: (projectId, projectName) => ipcRenderer.invoke("add-photos", projectId, projectName),
  openFolder: (target) => ipcRenderer.invoke("open-folder", target),
  onImportProgress: on("import-progress"),
  detectSpots: (projectId, options) => ipcRenderer.invoke("detect-spots", projectId, options),
  onSpotProgress: on("spot-progress"),
  exportSpray: (projectId) => ipcRenderer.invoke("export-spray", projectId),
  exportFiles: (projectId, ids) => ipcRenderer.invoke("export-files", projectId, ids),
  onExportProgress: on("export-progress"),
});

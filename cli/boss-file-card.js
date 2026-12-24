import { arrayOf, bossId, hasShape, oneOf, stringValue, whole } from './boss-shape.js';

                                                  
                                                                                                 

                                                                                                                  
                                                                                                                               
                                                                                                              
                                                               
export const BOSS_UPLOAD_BYTES = 64 * 1024;
                                                                                                   

const fileHoppy = (value         ) => hasShape(value, { name: stringValue, id: bossId });
const fileEntry = (value         ) => hasShape(value, { name: stringValue, type: oneOf('folder', 'file') }, { size: whole, modified: stringValue });

export function isBossFilesCard(value         )                         {
  return hasShape(value, { kind: oneOf('files'), hoppy: fileHoppy, path: stringValue,
    entries: entries => Array.isArray(entries) && entries.length <= 200 && arrayOf(fileEntry)(entries) }, { more: flag => flag === true });
}

export function isBossFileCard(value         )                        {
  return hasShape(value, { kind: oneOf('file'), hoppy: fileHoppy, path: stringValue, size: whole },
    { text: stringValue, truncated: flag => flag === true });
}

export function isBossDownloadCard(value         )                            {
  return hasShape(value, { kind: oneOf('download'), hoppy: fileHoppy, path: stringValue, name: stringValue }, { size: whole });
}

export function isBossUploadCard(value         )                          {
  return hasShape(value, { kind: oneOf('upload'), hoppy: fileHoppy });
}

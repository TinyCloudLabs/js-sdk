export const manifest = {
  app_id: 'xyz.tinycloud.notes-example',
  name: 'TinyCloud Notes',
  space: 'default',
  defaults: false,
  includePublicSpace: false,
  prefix: '',
  permissions: [{ service: 'tinycloud.kv', space: 'default', path: 'example-notes/', actions: ['get', 'put'] }],
};

// Vercel entry point: boots the Nest/Fastify app once per instance and hands every request to it.
const { createApp } = require("../dist/app");

let ready;
module.exports = async (req, res) => {
  ready ??= (async () => {
    const app = await createApp();
    await app.init();
    const fastify = app.getHttpAdapter().getInstance();
    await fastify.ready();
    return fastify;
  })();
  const fastify = await ready;
  fastify.server.emit("request", req, res);
};

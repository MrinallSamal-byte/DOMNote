/** @type {import('next').NextConfig} */
const config = {
  // Tests open the dev server as 127.0.0.1 as well as localhost.
  allowedDevOrigins: ['127.0.0.1'],
  devIndicators: false,
  // Next would otherwise write an AGENTS.md into the fixture.
  agentRules: false,
};
export default config;

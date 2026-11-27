module.exports = {
  reactStrictMode: true,

  // ssh2 uses optional native modules (cpu-features, sshcrypto.node). Keeping
  // it out of the webpack bundle removes the "Module not found" warnings.
  experimental: {
    serverComponentsExternalPackages: ["ssh2", "ssh2-sftp-client", "cpu-features"],
  },
};

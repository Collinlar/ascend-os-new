const path = require("path");

module.exports = function (api) {
  api.cache(true);
  return {
    presets: [
      ["babel-preset-expo", { jsxImportSource: "nativewind" }],
      "nativewind/babel",
    ],
    plugins: [
      [
        "module-resolver",
        {
          alias: {
            // "@/lib/ids" resolves to the repo root, the same as in the web
            // app, so shared files keep their imports unchanged.
            "@": path.resolve(__dirname, ".."),
            // The mobile app's own code.
            "~": path.resolve(__dirname, "src"),
          },
        },
      ],
    ],
  };
};

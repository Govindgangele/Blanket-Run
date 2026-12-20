# Dependencies and assets

The v4 fixtures, names, locations and quantities are fictional. No operational shelter data, weather feed or personal records are used by the platform. The team supplied the v4 test matrix. The infrastructure and QA code use Node 24 and the AWS CLI v2. No external library source was edited by Member D. Preserve applicable upstream notices in distributed builds.

Local verification used [DynamoDB Local 3.3.2](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/DynamoDBLocal.DownloadingAndRunning.html) under the Amazon DynamoDB Local License Agreement, [OpenJDK 21](https://openjdk.org/projects/jdk/21/) under GPL v2 with the Classpath Exception, [cfn-lint 1.64.0](https://pypi.org/project/cfn-lint/1.64.0/) under MIT-0 and [Node.js 24.24.0](https://nodejs.org/) under its MIT and bundled third-party licenses. These tools are unmodified and their binaries are not redistributed. The optional live CLI steps require [AWS CLI v2](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html).

The package table was generated with node qa/scripts/credits.mjs. Missing package manifests at generation time — none.

Fonts: IBM Plex Sans and IBM Plex Mono, SIL OFL 1.1, with notices in web/public/fonts. The winter illustration and line icons were adapted from the team's Field Ledger design study.

| Package and source | Version | License from lock | Use |
|---|---|---|---|
| [@aws-amplify/analytics](https://www.npmjs.com/package/@aws-amplify/analytics/v/7.2.0) | 7.2.0 | Apache-2.0 | web transitive |
| [@aws-amplify/api-graphql](https://www.npmjs.com/package/@aws-amplify/api-graphql/v/4.10.3) | 4.10.3 | Apache-2.0 | web transitive |
| [@aws-amplify/api-rest](https://www.npmjs.com/package/@aws-amplify/api-rest/v/4.7.2) | 4.7.2 | Apache-2.0 | web transitive |
| [@aws-amplify/api](https://www.npmjs.com/package/@aws-amplify/api/v/6.4.4) | 6.4.4 | Apache-2.0 | web transitive |
| [@aws-amplify/auth](https://www.npmjs.com/package/@aws-amplify/auth/v/6.22.0) | 6.22.0 | Apache-2.0 | web transitive |
| [@aws-amplify/core](https://www.npmjs.com/package/@aws-amplify/core/v/6.19.3) | 6.19.3 | Apache-2.0 | web transitive |
| [@aws-amplify/data-schema-types](https://www.npmjs.com/package/@aws-amplify/data-schema-types/v/1.3.2) | 1.3.2 | Apache-2.0 | web transitive |
| [@aws-amplify/data-schema](https://www.npmjs.com/package/@aws-amplify/data-schema/v/1.26.3) | 1.26.3 | Apache-2.0 | web transitive |
| [@aws-amplify/datastore](https://www.npmjs.com/package/@aws-amplify/datastore/v/5.1.15) | 5.1.15 | Apache-2.0 | web transitive |
| [@aws-amplify/notifications](https://www.npmjs.com/package/@aws-amplify/notifications/v/2.2.0) | 2.2.0 | Apache-2.0 | web transitive |
| [@aws-amplify/storage](https://www.npmjs.com/package/@aws-amplify/storage/v/6.18.0) | 6.18.0 | Apache-2.0 | web transitive |
| [@aws-cdk/asset-awscli-v1](https://www.npmjs.com/package/@aws-cdk/asset-awscli-v1/v/2.2.298) | 2.2.298 | Apache-2.0 | infra transitive |
| [@aws-cdk/asset-node-proxy-agent-v6](https://www.npmjs.com/package/@aws-cdk/asset-node-proxy-agent-v6/v/2.1.3) | 2.1.3 | Apache-2.0 | infra transitive |
| [@aws-cdk/cloud-assembly-api](https://www.npmjs.com/package/@aws-cdk/cloud-assembly-api/v/2.5.0) | 2.5.0 | Apache-2.0 | infra transitive |
| [@aws-cdk/cloud-assembly-schema](https://www.npmjs.com/package/@aws-cdk/cloud-assembly-schema/v/55.7.0) | 55.7.0 | Apache-2.0 | infra transitive |
| [@aws-crypto/sha256-js](https://www.npmjs.com/package/@aws-crypto/sha256-js/v/5.2.0) | 5.2.0 | Apache-2.0 | web transitive |
| [@aws-crypto/util](https://www.npmjs.com/package/@aws-crypto/util/v/5.2.0) | 5.2.0 | Apache-2.0 | web transitive |
| [@aws-sdk/client-cloudformation](https://www.npmjs.com/package/@aws-sdk/client-cloudformation/v/3.1194.0) | 3.1194.0 | Apache-2.0 | qa direct |
| [@aws-sdk/client-cognito-identity-provider](https://www.npmjs.com/package/@aws-sdk/client-cognito-identity-provider/v/3.1194.0) | 3.1194.0 | Apache-2.0 | qa direct |
| [@aws-sdk/client-dynamodb](https://www.npmjs.com/package/@aws-sdk/client-dynamodb/v/3.1194.0) | 3.1194.0 | Apache-2.0 | api direct, qa direct |
| [@aws-sdk/client-firehose](https://www.npmjs.com/package/@aws-sdk/client-firehose/v/3.1194.0) | 3.1194.0 | Apache-2.0 | web transitive |
| [@aws-sdk/client-kinesis](https://www.npmjs.com/package/@aws-sdk/client-kinesis/v/3.1194.0) | 3.1194.0 | Apache-2.0 | web transitive |
| [@aws-sdk/client-personalize-events](https://www.npmjs.com/package/@aws-sdk/client-personalize-events/v/3.1194.0) | 3.1194.0 | Apache-2.0 | web transitive |
| [@aws-sdk/client-sts](https://www.npmjs.com/package/@aws-sdk/client-sts/v/3.1194.0) | 3.1194.0 | Apache-2.0 | qa direct |
| [@aws-sdk/core](https://www.npmjs.com/package/@aws-sdk/core/v/3.982.2) | 3.982.2 | Apache-2.0 | api transitive, web transitive, qa transitive |
| [@aws-sdk/credential-provider-env](https://www.npmjs.com/package/@aws-sdk/credential-provider-env/v/3.972.91) | 3.972.91 | Apache-2.0 | api transitive, web transitive, qa transitive |
| [@aws-sdk/credential-provider-http](https://www.npmjs.com/package/@aws-sdk/credential-provider-http/v/3.973.2) | 3.973.2 | Apache-2.0 | api transitive, web transitive, qa transitive |
| [@aws-sdk/credential-provider-ini](https://www.npmjs.com/package/@aws-sdk/credential-provider-ini/v/3.974.2) | 3.974.2 | Apache-2.0 | api transitive, web transitive, qa transitive |
| [@aws-sdk/credential-provider-login](https://www.npmjs.com/package/@aws-sdk/credential-provider-login/v/3.973.2) | 3.973.2 | Apache-2.0 | api transitive, web transitive, qa transitive |
| [@aws-sdk/credential-provider-node](https://www.npmjs.com/package/@aws-sdk/credential-provider-node/v/3.973.2) | 3.973.2 | Apache-2.0 | api transitive, web transitive, qa transitive |
| [@aws-sdk/credential-provider-process](https://www.npmjs.com/package/@aws-sdk/credential-provider-process/v/3.972.91) | 3.972.91 | Apache-2.0 | api transitive, web transitive, qa transitive |
| [@aws-sdk/credential-provider-sso](https://www.npmjs.com/package/@aws-sdk/credential-provider-sso/v/3.974.2) | 3.974.2 | Apache-2.0 | api transitive, web transitive, qa transitive |
| [@aws-sdk/credential-provider-web-identity](https://www.npmjs.com/package/@aws-sdk/credential-provider-web-identity/v/3.973.2) | 3.973.2 | Apache-2.0 | api transitive, web transitive, qa transitive |
| [@aws-sdk/dynamodb-codec](https://www.npmjs.com/package/@aws-sdk/dynamodb-codec/v/3.973.67) | 3.973.67 | Apache-2.0 | api transitive, qa transitive |
| [@aws-sdk/endpoint-cache](https://www.npmjs.com/package/@aws-sdk/endpoint-cache/v/3.972.11) | 3.972.11 | Apache-2.0 | api transitive, qa transitive |
| [@aws-sdk/lib-dynamodb](https://www.npmjs.com/package/@aws-sdk/lib-dynamodb/v/3.1194.0) | 3.1194.0 | Apache-2.0 | api direct, qa direct |
| [@aws-sdk/middleware-endpoint-discovery](https://www.npmjs.com/package/@aws-sdk/middleware-endpoint-discovery/v/3.972.43) | 3.972.43 | Apache-2.0 | api transitive, qa transitive |
| [@aws-sdk/nested-clients](https://www.npmjs.com/package/@aws-sdk/nested-clients/v/3.998.10) | 3.998.10 | Apache-2.0 | api transitive, web transitive, qa transitive |
| [@aws-sdk/signature-v4-multi-region](https://www.npmjs.com/package/@aws-sdk/signature-v4-multi-region/v/3.996.53) | 3.996.53 | Apache-2.0 | api transitive, web transitive, qa transitive |
| [@aws-sdk/token-providers](https://www.npmjs.com/package/@aws-sdk/token-providers/v/3.1194.0) | 3.1194.0 | Apache-2.0 | api transitive, web transitive, qa transitive |
| [@aws-sdk/types](https://www.npmjs.com/package/@aws-sdk/types/v/3.975.2) | 3.975.2 | Apache-2.0 | api transitive, web transitive, qa transitive |
| [@aws-sdk/util-dynamodb](https://www.npmjs.com/package/@aws-sdk/util-dynamodb/v/3.996.11) | 3.996.11 | Apache-2.0 | api transitive, qa transitive |
| [@aws-sdk/xml-builder](https://www.npmjs.com/package/@aws-sdk/xml-builder/v/3.972.45) | 3.972.45 | Apache-2.0 | api transitive, web transitive, qa transitive |
| [@aws/cloudformation-validate](https://www.npmjs.com/package/@aws/cloudformation-validate/v/1.17.1) | 1.17.1 | Apache-2.0 | infra transitive |
| [@aws/lambda-invoke-store](https://www.npmjs.com/package/@aws/lambda-invoke-store/v/0.3.0) | 0.3.0 | Apache-2.0 | api transitive, web transitive, qa transitive |
| [@balena/dockerignore](https://www.npmjs.com/package/@balena/dockerignore/v/1.0.2) | 1.0.2 | Apache-2.0 | infra transitive |
| [@esbuild/aix-ppc64](https://www.npmjs.com/package/@esbuild/aix-ppc64/v/0.28.2) | 0.28.2 | MIT | api transitive |
| [@esbuild/android-arm](https://www.npmjs.com/package/@esbuild/android-arm/v/0.28.2) | 0.28.2 | MIT | api transitive |
| [@esbuild/android-arm64](https://www.npmjs.com/package/@esbuild/android-arm64/v/0.28.2) | 0.28.2 | MIT | api transitive |
| [@esbuild/android-x64](https://www.npmjs.com/package/@esbuild/android-x64/v/0.28.2) | 0.28.2 | MIT | api transitive |
| [@esbuild/darwin-arm64](https://www.npmjs.com/package/@esbuild/darwin-arm64/v/0.28.2) | 0.28.2 | MIT | api transitive |
| [@esbuild/darwin-x64](https://www.npmjs.com/package/@esbuild/darwin-x64/v/0.28.2) | 0.28.2 | MIT | api transitive |
| [@esbuild/freebsd-arm64](https://www.npmjs.com/package/@esbuild/freebsd-arm64/v/0.28.2) | 0.28.2 | MIT | api transitive |
| [@esbuild/freebsd-x64](https://www.npmjs.com/package/@esbuild/freebsd-x64/v/0.28.2) | 0.28.2 | MIT | api transitive |
| [@esbuild/linux-arm](https://www.npmjs.com/package/@esbuild/linux-arm/v/0.28.2) | 0.28.2 | MIT | api transitive |
| [@esbuild/linux-arm64](https://www.npmjs.com/package/@esbuild/linux-arm64/v/0.28.2) | 0.28.2 | MIT | api transitive |
| [@esbuild/linux-ia32](https://www.npmjs.com/package/@esbuild/linux-ia32/v/0.28.2) | 0.28.2 | MIT | api transitive |
| [@esbuild/linux-loong64](https://www.npmjs.com/package/@esbuild/linux-loong64/v/0.28.2) | 0.28.2 | MIT | api transitive |
| [@esbuild/linux-mips64el](https://www.npmjs.com/package/@esbuild/linux-mips64el/v/0.28.2) | 0.28.2 | MIT | api transitive |
| [@esbuild/linux-ppc64](https://www.npmjs.com/package/@esbuild/linux-ppc64/v/0.28.2) | 0.28.2 | MIT | api transitive |
| [@esbuild/linux-riscv64](https://www.npmjs.com/package/@esbuild/linux-riscv64/v/0.28.2) | 0.28.2 | MIT | api transitive |
| [@esbuild/linux-s390x](https://www.npmjs.com/package/@esbuild/linux-s390x/v/0.28.2) | 0.28.2 | MIT | api transitive |
| [@esbuild/linux-x64](https://www.npmjs.com/package/@esbuild/linux-x64/v/0.28.2) | 0.28.2 | MIT | api transitive |
| [@esbuild/netbsd-arm64](https://www.npmjs.com/package/@esbuild/netbsd-arm64/v/0.28.2) | 0.28.2 | MIT | api transitive |
| [@esbuild/netbsd-x64](https://www.npmjs.com/package/@esbuild/netbsd-x64/v/0.28.2) | 0.28.2 | MIT | api transitive |
| [@esbuild/openbsd-arm64](https://www.npmjs.com/package/@esbuild/openbsd-arm64/v/0.28.2) | 0.28.2 | MIT | api transitive |
| [@esbuild/openbsd-x64](https://www.npmjs.com/package/@esbuild/openbsd-x64/v/0.28.2) | 0.28.2 | MIT | api transitive |
| [@esbuild/openharmony-arm64](https://www.npmjs.com/package/@esbuild/openharmony-arm64/v/0.28.2) | 0.28.2 | MIT | api transitive |
| [@esbuild/sunos-x64](https://www.npmjs.com/package/@esbuild/sunos-x64/v/0.28.2) | 0.28.2 | MIT | api transitive |
| [@esbuild/win32-arm64](https://www.npmjs.com/package/@esbuild/win32-arm64/v/0.28.2) | 0.28.2 | MIT | api transitive |
| [@esbuild/win32-ia32](https://www.npmjs.com/package/@esbuild/win32-ia32/v/0.28.2) | 0.28.2 | MIT | api transitive |
| [@esbuild/win32-x64](https://www.npmjs.com/package/@esbuild/win32-x64/v/0.28.2) | 0.28.2 | MIT | api transitive |
| [@isaacs/nonrecursive-glob-match](https://www.npmjs.com/package/@isaacs/nonrecursive-glob-match/v/1.1.0) | 1.1.0 | BlueOak-1.0.0 | infra transitive |
| [@nodable/entities](https://www.npmjs.com/package/@nodable/entities/v/3.1.0) | 3.1.0 | MIT | web transitive |
| [@oxc-project/types](https://www.npmjs.com/package/@oxc-project/types/v/0.163.0) | 0.163.0 | MIT | web transitive |
| [@rolldown/binding-android-arm-eabi](https://www.npmjs.com/package/@rolldown/binding-android-arm-eabi/v/1.5.1) | 1.5.1 | MIT | web transitive |
| [@rolldown/binding-android-arm64](https://www.npmjs.com/package/@rolldown/binding-android-arm64/v/1.5.1) | 1.5.1 | MIT | web transitive |
| [@rolldown/binding-darwin-arm64](https://www.npmjs.com/package/@rolldown/binding-darwin-arm64/v/1.5.1) | 1.5.1 | MIT | web transitive |
| [@rolldown/binding-darwin-x64](https://www.npmjs.com/package/@rolldown/binding-darwin-x64/v/1.5.1) | 1.5.1 | MIT | web transitive |
| [@rolldown/binding-freebsd-x64](https://www.npmjs.com/package/@rolldown/binding-freebsd-x64/v/1.5.1) | 1.5.1 | MIT | web transitive |
| [@rolldown/binding-linux-arm-gnueabihf](https://www.npmjs.com/package/@rolldown/binding-linux-arm-gnueabihf/v/1.5.1) | 1.5.1 | MIT | web transitive |
| [@rolldown/binding-linux-arm64-gnu](https://www.npmjs.com/package/@rolldown/binding-linux-arm64-gnu/v/1.5.1) | 1.5.1 | MIT | web transitive |
| [@rolldown/binding-linux-arm64-musl](https://www.npmjs.com/package/@rolldown/binding-linux-arm64-musl/v/1.5.1) | 1.5.1 | MIT | web transitive |
| [@rolldown/binding-linux-ppc64-gnu](https://www.npmjs.com/package/@rolldown/binding-linux-ppc64-gnu/v/1.5.1) | 1.5.1 | MIT | web transitive |
| [@rolldown/binding-linux-s390x-gnu](https://www.npmjs.com/package/@rolldown/binding-linux-s390x-gnu/v/1.5.1) | 1.5.1 | MIT | web transitive |
| [@rolldown/binding-linux-x64-gnu](https://www.npmjs.com/package/@rolldown/binding-linux-x64-gnu/v/1.5.1) | 1.5.1 | MIT | web transitive |
| [@rolldown/binding-linux-x64-musl](https://www.npmjs.com/package/@rolldown/binding-linux-x64-musl/v/1.5.1) | 1.5.1 | MIT | web transitive |
| [@rolldown/binding-openharmony-arm64](https://www.npmjs.com/package/@rolldown/binding-openharmony-arm64/v/1.5.1) | 1.5.1 | MIT | web transitive |
| [@rolldown/binding-wasm32-wasi](https://www.npmjs.com/package/@rolldown/binding-wasm32-wasi/v/1.5.1) | 1.5.1 | MIT | web transitive |
| [@rolldown/binding-win32-arm64-msvc](https://www.npmjs.com/package/@rolldown/binding-win32-arm64-msvc/v/1.5.1) | 1.5.1 | MIT | web transitive |
| [@rolldown/binding-win32-x64-msvc](https://www.npmjs.com/package/@rolldown/binding-win32-x64-msvc/v/1.5.1) | 1.5.1 | MIT | web transitive |
| [@rolldown/pluginutils](https://www.npmjs.com/package/@rolldown/pluginutils/v/1.1.2) | 1.1.2 | MIT | web transitive |
| [@smithy/core](https://www.npmjs.com/package/@smithy/core/v/3.43.3) | 3.43.3 | Apache-2.0 | api transitive, web transitive, qa transitive |
| [@smithy/credential-provider-imds](https://www.npmjs.com/package/@smithy/credential-provider-imds/v/4.6.0) | 4.6.0 | Apache-2.0 | api transitive, web transitive, qa transitive |
| [@smithy/fetch-http-handler](https://www.npmjs.com/package/@smithy/fetch-http-handler/v/5.8.1) | 5.8.1 | Apache-2.0 | api transitive, web transitive, qa transitive |
| [@smithy/is-array-buffer](https://www.npmjs.com/package/@smithy/is-array-buffer/v/2.2.0) | 2.2.0 | Apache-2.0 | web transitive |
| [@smithy/is-array-buffer](https://www.npmjs.com/package/@smithy/is-array-buffer/v/3.0.0) | 3.0.0 | Apache-2.0 | web transitive |
| [@smithy/md5-js](https://www.npmjs.com/package/@smithy/md5-js/v/2.0.7) | 2.0.7 | Apache-2.0 | web transitive |
| [@smithy/node-http-handler](https://www.npmjs.com/package/@smithy/node-http-handler/v/4.14.2) | 4.14.2 | Apache-2.0 | api transitive, web transitive, qa transitive |
| [@smithy/signature-v4](https://www.npmjs.com/package/@smithy/signature-v4/v/5.7.6) | 5.7.6 | Apache-2.0 | api transitive, web transitive, qa transitive |
| [@smithy/types](https://www.npmjs.com/package/@smithy/types/v/2.12.0) | 2.12.0 | Apache-2.0 | web transitive |
| [@smithy/types](https://www.npmjs.com/package/@smithy/types/v/3.7.2) | 3.7.2 | Apache-2.0 | web transitive |
| [@smithy/types](https://www.npmjs.com/package/@smithy/types/v/4.21.0) | 4.21.0 | Apache-2.0 | api transitive, web transitive, qa transitive |
| [@smithy/util-base64](https://www.npmjs.com/package/@smithy/util-base64/v/3.0.0) | 3.0.0 | Apache-2.0 | web transitive |
| [@smithy/util-buffer-from](https://www.npmjs.com/package/@smithy/util-buffer-from/v/2.2.0) | 2.2.0 | Apache-2.0 | web transitive |
| [@smithy/util-buffer-from](https://www.npmjs.com/package/@smithy/util-buffer-from/v/3.0.0) | 3.0.0 | Apache-2.0 | web transitive |
| [@smithy/util-hex-encoding](https://www.npmjs.com/package/@smithy/util-hex-encoding/v/2.0.0) | 2.0.0 | Apache-2.0 | web transitive |
| [@smithy/util-utf8](https://www.npmjs.com/package/@smithy/util-utf8/v/2.0.0) | 2.0.0 | Apache-2.0 | web transitive |
| [@smithy/util-utf8](https://www.npmjs.com/package/@smithy/util-utf8/v/3.0.0) | 3.0.0 | Apache-2.0 | web transitive |
| [@types/aws-lambda](https://www.npmjs.com/package/@types/aws-lambda/v/8.10.165) | 8.10.165 | MIT | web transitive |
| [@types/json-schema](https://www.npmjs.com/package/@types/json-schema/v/7.0.15) | 7.0.15 | MIT | web transitive |
| [@types/node](https://www.npmjs.com/package/@types/node/v/24.19.5) | 24.19.5 | MIT | api direct, infra direct |
| [@types/react-dom](https://www.npmjs.com/package/@types/react-dom/v/19.3.0) | 19.3.0 | MIT | web direct |
| [@types/react](https://www.npmjs.com/package/@types/react/v/19.3.4) | 19.3.4 | MIT | web direct |
| [@types/uuid](https://www.npmjs.com/package/@types/uuid/v/9.0.8) | 9.0.8 | MIT | web transitive |
| [@typescript/typescript-aix-ppc64](https://www.npmjs.com/package/@typescript/typescript-aix-ppc64/v/7.1.2) | 7.1.2 | Apache-2.0 | domain transitive, api transitive, infra transitive |
| [@typescript/typescript-android-arm64](https://www.npmjs.com/package/@typescript/typescript-android-arm64/v/7.1.2) | 7.1.2 | Apache-2.0 | domain transitive, api transitive, infra transitive |
| [@typescript/typescript-darwin-arm64](https://www.npmjs.com/package/@typescript/typescript-darwin-arm64/v/7.1.2) | 7.1.2 | Apache-2.0 | domain transitive, api transitive, infra transitive |
| [@typescript/typescript-darwin-x64](https://www.npmjs.com/package/@typescript/typescript-darwin-x64/v/7.1.2) | 7.1.2 | Apache-2.0 | domain transitive, api transitive, infra transitive |
| [@typescript/typescript-freebsd-arm64](https://www.npmjs.com/package/@typescript/typescript-freebsd-arm64/v/7.1.2) | 7.1.2 | Apache-2.0 | domain transitive, api transitive, infra transitive |
| [@typescript/typescript-freebsd-x64](https://www.npmjs.com/package/@typescript/typescript-freebsd-x64/v/7.1.2) | 7.1.2 | Apache-2.0 | domain transitive, api transitive, infra transitive |
| [@typescript/typescript-linux-arm](https://www.npmjs.com/package/@typescript/typescript-linux-arm/v/7.1.2) | 7.1.2 | Apache-2.0 | domain transitive, api transitive, infra transitive |
| [@typescript/typescript-linux-arm64](https://www.npmjs.com/package/@typescript/typescript-linux-arm64/v/7.1.2) | 7.1.2 | Apache-2.0 | domain transitive, api transitive, infra transitive |
| [@typescript/typescript-linux-loong64](https://www.npmjs.com/package/@typescript/typescript-linux-loong64/v/7.1.2) | 7.1.2 | Apache-2.0 | domain transitive, api transitive, infra transitive |
| [@typescript/typescript-linux-mips64el](https://www.npmjs.com/package/@typescript/typescript-linux-mips64el/v/7.1.2) | 7.1.2 | Apache-2.0 | domain transitive, api transitive, infra transitive |
| [@typescript/typescript-linux-ppc64](https://www.npmjs.com/package/@typescript/typescript-linux-ppc64/v/7.1.2) | 7.1.2 | Apache-2.0 | domain transitive, api transitive, infra transitive |
| [@typescript/typescript-linux-riscv64](https://www.npmjs.com/package/@typescript/typescript-linux-riscv64/v/7.1.2) | 7.1.2 | Apache-2.0 | domain transitive, api transitive, infra transitive |
| [@typescript/typescript-linux-s390x](https://www.npmjs.com/package/@typescript/typescript-linux-s390x/v/7.1.2) | 7.1.2 | Apache-2.0 | domain transitive, api transitive, infra transitive |
| [@typescript/typescript-linux-x64](https://www.npmjs.com/package/@typescript/typescript-linux-x64/v/7.1.2) | 7.1.2 | Apache-2.0 | domain transitive, api transitive, infra transitive |
| [@typescript/typescript-netbsd-arm64](https://www.npmjs.com/package/@typescript/typescript-netbsd-arm64/v/7.1.2) | 7.1.2 | Apache-2.0 | domain transitive, api transitive, infra transitive |
| [@typescript/typescript-netbsd-x64](https://www.npmjs.com/package/@typescript/typescript-netbsd-x64/v/7.1.2) | 7.1.2 | Apache-2.0 | domain transitive, api transitive, infra transitive |
| [@typescript/typescript-openbsd-arm64](https://www.npmjs.com/package/@typescript/typescript-openbsd-arm64/v/7.1.2) | 7.1.2 | Apache-2.0 | domain transitive, api transitive, infra transitive |
| [@typescript/typescript-openbsd-x64](https://www.npmjs.com/package/@typescript/typescript-openbsd-x64/v/7.1.2) | 7.1.2 | Apache-2.0 | domain transitive, api transitive, infra transitive |
| [@typescript/typescript-sunos-x64](https://www.npmjs.com/package/@typescript/typescript-sunos-x64/v/7.1.2) | 7.1.2 | Apache-2.0 | domain transitive, api transitive, infra transitive |
| [@typescript/typescript-win32-arm64](https://www.npmjs.com/package/@typescript/typescript-win32-arm64/v/7.1.2) | 7.1.2 | Apache-2.0 | domain transitive, api transitive, infra transitive |
| [@typescript/typescript-win32-x64](https://www.npmjs.com/package/@typescript/typescript-win32-x64/v/7.1.2) | 7.1.2 | Apache-2.0 | domain transitive, api transitive, infra transitive |
| [acorn](https://www.npmjs.com/package/acorn/v/8.19.2) | 8.19.2 | MIT | infra direct |
| [ajv-formats](https://www.npmjs.com/package/ajv-formats/v/3.0.1) | 3.0.1 | MIT | api direct |
| [ajv](https://www.npmjs.com/package/ajv/v/8.20.0) | 8.20.0 | MIT | api direct |
| [anynum](https://www.npmjs.com/package/anynum/v/1.0.1) | 1.0.1 | MIT | web transitive |
| [aws-amplify](https://www.npmjs.com/package/aws-amplify/v/6.22.3) | 6.22.3 | Apache-2.0 | web direct |
| [aws-cdk-lib](https://www.npmjs.com/package/aws-cdk-lib/v/2.279.0) | 2.279.0 | Apache-2.0 | infra direct |
| [aws-cdk](https://www.npmjs.com/package/aws-cdk/v/2.1151.0) | 2.1151.0 | Apache-2.0 | infra direct |
| [balanced-match](https://www.npmjs.com/package/balanced-match/v/4.0.4) | 4.0.4 | MIT | infra transitive |
| [base64-js](https://www.npmjs.com/package/base64-js/v/1.5.1) | 1.5.1 | MIT | web transitive |
| [bowser](https://www.npmjs.com/package/bowser/v/2.15.1) | 2.15.1 | MIT | api transitive, web transitive, qa transitive |
| [brace-expansion](https://www.npmjs.com/package/brace-expansion/v/5.1.4) | 5.1.4 | MIT | infra transitive |
| [buffer](https://www.npmjs.com/package/buffer/v/4.9.2) | 4.9.2 | MIT | web transitive |
| [case](https://www.npmjs.com/package/case/v/1.6.3) | 1.6.3 | (MIT OR GPL-3.0-or-later) | infra transitive |
| [constructs](https://www.npmjs.com/package/constructs/v/10.8.1) | 10.8.1 | Apache-2.0 | infra direct |
| [crc-32](https://www.npmjs.com/package/crc-32/v/1.2.2) | 1.2.2 | Apache-2.0 | web transitive |
| [csstype](https://www.npmjs.com/package/csstype/v/3.2.4) | 3.2.4 | MIT | web transitive |
| [detect-libc](https://www.npmjs.com/package/detect-libc/v/2.1.2) | 2.1.2 | Apache-2.0 | web transitive |
| [esbuild](https://www.npmjs.com/package/esbuild/v/0.28.2) | 0.28.2 | MIT | api direct |
| [fast-deep-equal](https://www.npmjs.com/package/fast-deep-equal/v/3.1.3) | 3.1.3 | MIT | api transitive |
| [fast-uri](https://www.npmjs.com/package/fast-uri/v/3.1.9) | 3.1.9 | BSD-3-Clause | api transitive |
| [fast-xml-builder](https://www.npmjs.com/package/fast-xml-builder/v/1.3.2) | 1.3.2 | MIT | web transitive |
| [fast-xml-parser](https://www.npmjs.com/package/fast-xml-parser/v/5.12.1) | 5.12.1 | MIT | web transitive |
| [fdir](https://www.npmjs.com/package/fdir/v/6.5.0) | 6.5.0 | MIT | web transitive |
| [fflate](https://www.npmjs.com/package/fflate/v/0.8.4) | 0.8.4 | MIT | infra direct |
| [fs-extra](https://www.npmjs.com/package/fs-extra/v/11.4.1) | 11.4.1 | MIT | infra transitive |
| [fsevents](https://www.npmjs.com/package/fsevents/v/2.3.3) | 2.3.3 | MIT | api transitive, web transitive |
| [graceful-fs](https://www.npmjs.com/package/graceful-fs/v/4.2.12) | 4.2.12 | BlueOak-1.0.0 | infra transitive |
| [graphql](https://www.npmjs.com/package/graphql/v/15.8.0) | 15.8.0 | MIT | web transitive |
| [idb](https://www.npmjs.com/package/idb/v/5.0.6) | 5.0.6 | ISC | web transitive |
| [ieee754](https://www.npmjs.com/package/ieee754/v/1.2.1) | 1.2.1 | BSD-3-Clause | web transitive |
| [ignore](https://www.npmjs.com/package/ignore/v/5.3.2) | 5.3.2 | MIT | infra transitive |
| [immer](https://www.npmjs.com/package/immer/v/11.2.15) | 11.2.15 | MIT | web transitive |
| [is-unsafe](https://www.npmjs.com/package/is-unsafe/v/2.0.3) | 2.0.3 | MIT | web transitive |
| [isarray](https://www.npmjs.com/package/isarray/v/1.0.0) | 1.0.0 | MIT | web transitive |
| [js-cookie](https://www.npmjs.com/package/js-cookie/v/3.0.8) | 3.0.8 | MIT | web transitive |
| [json-schema-traverse](https://www.npmjs.com/package/json-schema-traverse/v/1.0.0) | 1.0.0 | MIT | api transitive |
| [json-source-map](https://www.npmjs.com/package/json-source-map/v/0.6.1) | 0.6.1 | MIT | infra transitive |
| [jsonfile](https://www.npmjs.com/package/jsonfile/v/6.2.1) | 6.2.1 | MIT | infra transitive |
| [jsonschema](https://www.npmjs.com/package/jsonschema/v/1.5.0) | 1.5.0 | MIT | infra transitive |
| [lightningcss-android-arm64](https://www.npmjs.com/package/lightningcss-android-arm64/v/1.33.0) | 1.33.0 | MPL-2.0 | web transitive |
| [lightningcss-darwin-arm64](https://www.npmjs.com/package/lightningcss-darwin-arm64/v/1.33.0) | 1.33.0 | MPL-2.0 | web transitive |
| [lightningcss-darwin-x64](https://www.npmjs.com/package/lightningcss-darwin-x64/v/1.33.0) | 1.33.0 | MPL-2.0 | web transitive |
| [lightningcss-freebsd-x64](https://www.npmjs.com/package/lightningcss-freebsd-x64/v/1.33.0) | 1.33.0 | MPL-2.0 | web transitive |
| [lightningcss-linux-arm-gnueabihf](https://www.npmjs.com/package/lightningcss-linux-arm-gnueabihf/v/1.33.0) | 1.33.0 | MPL-2.0 | web transitive |
| [lightningcss-linux-arm64-gnu](https://www.npmjs.com/package/lightningcss-linux-arm64-gnu/v/1.33.0) | 1.33.0 | MPL-2.0 | web transitive |
| [lightningcss-linux-arm64-musl](https://www.npmjs.com/package/lightningcss-linux-arm64-musl/v/1.33.0) | 1.33.0 | MPL-2.0 | web transitive |
| [lightningcss-linux-x64-gnu](https://www.npmjs.com/package/lightningcss-linux-x64-gnu/v/1.33.0) | 1.33.0 | MPL-2.0 | web transitive |
| [lightningcss-linux-x64-musl](https://www.npmjs.com/package/lightningcss-linux-x64-musl/v/1.33.0) | 1.33.0 | MPL-2.0 | web transitive |
| [lightningcss-win32-arm64-msvc](https://www.npmjs.com/package/lightningcss-win32-arm64-msvc/v/1.33.0) | 1.33.0 | MPL-2.0 | web transitive |
| [lightningcss-win32-x64-msvc](https://www.npmjs.com/package/lightningcss-win32-x64-msvc/v/1.33.0) | 1.33.0 | MPL-2.0 | web transitive |
| [lightningcss](https://www.npmjs.com/package/lightningcss/v/1.33.0) | 1.33.0 | MPL-2.0 | web transitive |
| [lodash](https://www.npmjs.com/package/lodash/v/4.18.1) | 4.18.1 | MIT | web transitive |
| [mime-db](https://www.npmjs.com/package/mime-db/v/1.52.0) | 1.52.0 | MIT | infra transitive |
| [mime-types](https://www.npmjs.com/package/mime-types/v/2.1.35) | 2.1.35 | MIT | infra transitive |
| [minimatch](https://www.npmjs.com/package/minimatch/v/11.0.12) | 11.0.12 | BlueOak-1.0.0 | infra transitive |
| [mnemonist](https://www.npmjs.com/package/mnemonist/v/0.38.3) | 0.38.3 | MIT | api transitive, qa transitive |
| [nanoid](https://www.npmjs.com/package/nanoid/v/3.3.20) | 3.3.20 | MIT | web transitive |
| [napi-windows-process-start-time](https://www.npmjs.com/package/napi-windows-process-start-time/v/0.1.0) | 0.1.0 | MIT | web transitive |
| [obliterator](https://www.npmjs.com/package/obliterator/v/1.6.1) | 1.6.1 | MIT | api transitive, qa transitive |
| [path-expression-matcher](https://www.npmjs.com/package/path-expression-matcher/v/1.6.2) | 1.6.2 | MIT | web transitive |
| [picocolors](https://www.npmjs.com/package/picocolors/v/1.1.1) | 1.1.1 | ISC | web transitive |
| [picomatch](https://www.npmjs.com/package/picomatch/v/4.0.7) | 4.0.7 | MIT | web transitive |
| [postcss](https://www.npmjs.com/package/postcss/v/8.5.35) | 8.5.35 | MIT | web transitive |
| [prettier](https://www.npmjs.com/package/prettier/v/3.10.3) | 3.10.3 | MIT | api direct |
| [punycode](https://www.npmjs.com/package/punycode/v/2.3.1) | 2.3.1 | MIT | infra transitive |
| [react-dom](https://www.npmjs.com/package/react-dom/v/19.3.1) | 19.3.1 | MIT | web direct |
| [react](https://www.npmjs.com/package/react/v/19.3.1) | 19.3.1 | MIT | web direct |
| [require-from-string](https://www.npmjs.com/package/require-from-string/v/2.0.2) | 2.0.2 | MIT | api transitive |
| [rolldown](https://www.npmjs.com/package/rolldown/v/1.5.1) | 1.5.1 | MIT | web transitive |
| [rxjs](https://www.npmjs.com/package/rxjs/v/7.8.2) | 7.8.2 | Apache-2.0 | web transitive |
| [scheduler](https://www.npmjs.com/package/scheduler/v/0.28.0) | 0.28.0 | MIT | web transitive |
| [semver](https://www.npmjs.com/package/semver/v/7.8.6) | 7.8.6 | ISC | infra transitive |
| [source-map-js](https://www.npmjs.com/package/source-map-js/v/1.3.0) | 1.3.0 | BSD-3-Clause | web transitive |
| [strnum](https://www.npmjs.com/package/strnum/v/2.5.1) | 2.5.1 | MIT | web transitive |
| [tinyglobby](https://www.npmjs.com/package/tinyglobby/v/0.2.17) | 0.2.17 | MIT | web transitive |
| [tslib](https://www.npmjs.com/package/tslib/v/2.9.1) | 2.9.1 | 0BSD | api transitive, web transitive, qa transitive |
| [tsx](https://www.npmjs.com/package/tsx/v/4.23.16) | 4.23.16 | MIT | api direct |
| [typescript](https://www.npmjs.com/package/typescript/v/5.9.3) | 5.9.3 | Apache-2.0 | web direct |
| [typescript](https://www.npmjs.com/package/typescript/v/7.1.2) | 7.1.2 | Apache-2.0 | domain direct, api direct, infra direct |
| [ulid](https://www.npmjs.com/package/ulid/v/2.4.0) | 2.4.0 | MIT | web transitive |
| [undici-types](https://www.npmjs.com/package/undici-types/v/7.24.6) | 7.24.6 | MIT | api transitive, infra transitive |
| [universalify](https://www.npmjs.com/package/universalify/v/2.0.1) | 2.0.1 | MIT | infra transitive |
| [uuid](https://www.npmjs.com/package/uuid/v/11.1.1) | 11.1.1 | MIT | web transitive |
| [vite](https://www.npmjs.com/package/vite/v/8.4.4) | 8.4.4 | MIT | web direct |
| [xml-naming](https://www.npmjs.com/package/xml-naming/v/0.3.1) | 0.3.1 | MIT | web transitive |
| [yaml](https://www.npmjs.com/package/yaml/v/1.10.3) | 1.10.3 | ISC | infra transitive |

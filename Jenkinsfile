// test-labs — Sample CI Pipeline (Jenkins Declarative)
//
// This is a generic template. Adapt the agent label, Docker registry,
// secret IDs, and post-stage handlers to match your CI platform.
//
// Pipeline:
//   1. Checkout (captures BUILD_TIME + GIT_SHORT_COMMIT)
//   2. Ensure CI Base Image — build/cache Docker image (keyed by PW + pnpm version)
//   3. Install — pnpm install
//   4. Audit Coverage — verify coverage-matrix.json claims match annotations
//   5. Unit Tests — vitest, fast, no instance needed
//   6. E2E Tests — pnpm test:batch (or pnpm test:scheduled if cron-triggered)
//   7. Notify — post-stage notification (optional)
//
// Required Jenkins folder-level secrets / config (adapt as needed):
//   E2E_USERNAME / E2E_PASSWORD — credentials env vars (or wire your own
//                                 secret store via withCredentials)
//   WEBHOOK_URL                 — Teams/Slack webhook (optional)
//
// Schedule:
//   Triggered nightly on master via the cron block. PR builds run on
//   push only; nightly cron runs against master only.

pipeline {
  agent any

  options {
    disableConcurrentBuilds(abortPrevious: true)
  }

  // Nightly schedule: ~07:00 UTC. The `H` lets Jenkins jitter the minute.
  triggers {
    cron(env.BRANCH_NAME == 'master' ? 'H 7 * * *' : '')
  }

  environment {
    DOCKER_BUILDKIT = '1'
  }

  parameters {
    string(name: 'TEST_INSTANCE', defaultValue: '', description: 'Test instance URL override')
  }

  stages {
    stage('Checkout') {
      steps {
        cleanWs()
        script {
          def checkoutRes = checkout scm
          env.GIT_SHORT_COMMIT = "${checkoutRes.GIT_COMMIT[0..6]}"
          env.BUILD_TIME = new Date().format('yyMMdd.HHmm', TimeZone.getTimeZone('UTC'))
          echo "Build version: ${env.BUILD_TIME}-${env.GIT_SHORT_COMMIT}"
        }
      }
    }

    stage('Ensure CI Base Image') {
      steps {
        script {
          def pwVersion = sh(
            script: "grep -oE '^  playwright@[0-9]+\\.[0-9]+\\.[0-9]+:' pnpm-lock.yaml | head -1 | grep -oE '[0-9]+\\.[0-9]+\\.[0-9]+'",
            returnStdout: true
          ).trim()
          def pnpmVersion = sh(
            script: "grep -oE '\"pnpm@[0-9]+\\.[0-9]+\\.[0-9]+' package.json | grep -oE '[0-9]+\\.[0-9]+\\.[0-9]+'",
            returnStdout: true
          ).trim()
          def imageRev = '1'
          def tag = "test-labs-ci-base:pw-${pwVersion}-pnpm-${pnpmVersion}-r${imageRev}"

          def exists = sh(
            script: "docker image inspect ${tag} >/dev/null 2>&1 && echo yes || echo no",
            returnStdout: true
          ).trim()

          if (exists == 'no') {
            echo "Building CI base image ${tag}..."
            sh """
            docker build \\
              --build-arg PLAYWRIGHT_VERSION=${pwVersion} \\
              --build-arg PNPM_VERSION=${pnpmVersion} \\
              -t ${tag} \\
              -f Dockerfile .
            """
          } else {
            echo "CI base image ${tag} already exists — skipping build."
          }
          env.CI_BASE_IMAGE = tag
        }
      }
    }

    stage('Install') {
      steps {
        sh """
        docker run --rm \\
          -v ${WORKSPACE}:${WORKSPACE} \\
          -w ${WORKSPACE} \\
          ${env.CI_BASE_IMAGE} \\
          sh -c 'corepack enable && pnpm install --frozen-lockfile'
        """
      }
    }

    // Audit coverage-matrix.json claims before running any tests.
    stage('Audit Coverage') {
      steps {
        catchError(buildResult: 'FAILURE', stageResult: 'FAILURE') {
          sh """
          docker run --rm \\
            -v ${WORKSPACE}:${WORKSPACE} \\
            -w ${WORKSPACE} \\
            ${env.CI_BASE_IMAGE} \\
            node scripts/check-coverage.cjs
          """
        }
      }
    }

    // Unit tests first — fast, isolated.
    stage('Unit Tests') {
      steps {
        catchError(buildResult: 'FAILURE', stageResult: 'FAILURE') {
          sh """
          docker run --rm \\
            -v ${WORKSPACE}:${WORKSPACE} \\
            -w ${WORKSPACE} \\
            ${env.CI_BASE_IMAGE} \\
            sh -c 'corepack enable && pnpm test:unit'
          """
        }
      }
      post {
        always {
          junit testResults: 'target/xunit-reports/unit-tests.xml', allowEmptyResults: true
        }
      }
    }

    stage('E2E Tests') {
      steps {
        catchError(buildResult: 'FAILURE', stageResult: 'FAILURE') {
          script {
            def instanceUrl = params.TEST_INSTANCE ?: env.TEST_INSTANCE ?: ''
            def isCron = currentBuild.getBuildCauses('hudson.triggers.TimerTrigger$TimerTriggerCause').size() > 0
            def runCmd
            def releaseFolders

            if (isCron) {
              releaseFolders = sh(
                returnStdout: true,
                script: "docker run --rm -v ${WORKSPACE}:${WORKSPACE} -w ${WORKSPACE} ${env.CI_BASE_IMAGE} node runner/schedule.cjs --comma"
              ).trim()
              echo "Scheduled run — folders=${releaseFolders}"
              runCmd = 'pnpm test:scheduled'
            } else {
              releaseFolders = sh(
                returnStdout: true,
                script: "docker run --rm -v ${WORKSPACE}:${WORKSPACE} -w ${WORKSPACE} ${env.CI_BASE_IMAGE} node -p \"require('./coverage-matrix.json').ci.folders.join(',')\""
              ).trim()
              echo "PR/push run — E2E_RELEASE_FOLDERS=${releaseFolders}"
              runCmd = 'pnpm test:batch'
            }

            // E2E_USERNAME / E2E_PASSWORD should come from a Jenkins credential
            // binding. Replace the inline empty values below with your actual
            // secret IDs:
            //   withCredentials([
            //     usernamePassword(credentialsId: 'test-app-creds',
            //                      usernameVariable: 'E2E_USERNAME',
            //                      passwordVariable: 'E2E_PASSWORD')
            //   ]) { ... sh """ ... """ }
            // Fail fast if credentials were not injected — avoids a confusing
            // 401 deep in the run where the real problem is missing env vars.
            sh """
            if [ -z "${env.E2E_USERNAME ?: ''}" ] || [ -z "${env.E2E_PASSWORD ?: ''}" ]; then
              echo "ERROR: E2E_USERNAME / E2E_PASSWORD are not set."
              echo "  Wire them via Jenkins withCredentials (credentialsId: 'your-cred-id')"
              echo "  or inject them as environment variables before this stage."
              exit 1
            fi
            set +e
            mkdir -p ${WORKSPACE}/target/e2e-logs
            (docker run --rm \\
              -v ${WORKSPACE}:${WORKSPACE} \\
              -w ${WORKSPACE} \\
              -e CI=true \\
              -e NO_COLOR=1 \\
              -e TEST_INSTANCE=${instanceUrl} \\
              -e E2E_RELEASE_FOLDERS=${releaseFolders} \\
              -e E2E_USERNAME=${env.E2E_USERNAME ?: ''} \\
              -e E2E_PASSWORD=${env.E2E_PASSWORD ?: ''} \\
              -e BRANCH_NAME='${env.BRANCH_NAME ?: ''}' \\
              ${env.CI_BASE_IMAGE} \\
              sh -c 'corepack enable && ([ -d node_modules ] || pnpm install --frozen-lockfile) && ${runCmd}'; \\
              echo \$? > /tmp/e2e-rc) 2>&1 | tee ${WORKSPACE}/target/e2e-logs/docker-run.log
            E2E_RC=\$(cat /tmp/e2e-rc 2>/dev/null || echo 1)
            exit \$E2E_RC
            """
          }
        }
      }
      post {
        always {
          junit testResults: 'target/xunit-reports/**/*.xml', allowEmptyResults: true
          archiveArtifacts artifacts: 'target/e2e-logs/**,target/e2e-screenshots/**,playwright-report/**', allowEmptyArchive: true
        }
      }
    }

    // Optional: post-stage notification (Teams / Slack / etc.).
    // Wire in your own webhook fetcher in scripts/teams-report.cjs and
    // un-comment this block.
    //
    // stage('Notify') {
    //   when {
    //     allOf {
    //       branch 'master'
    //       expression { env.CHANGE_ID == null }
    //       expression { fileExists('target/batch-results/final_results.json') }
    //     }
    //   }
    //   steps {
    //     catchError(buildResult: 'SUCCESS', stageResult: 'SUCCESS') {
    //       sh """
    //       docker run --rm \\
    //         -v ${WORKSPACE}:${WORKSPACE} \\
    //         -w ${WORKSPACE} \\
    //         -e WEBHOOK_URL='${env.WEBHOOK_URL ?: ''}' \\
    //         ${env.CI_BASE_IMAGE} \\
    //         node scripts/teams-report.cjs
    //       """
    //     }
    //   }
    // }
  }

  post {
    always {
      cleanWs notFailBuild: true
    }
  }
}

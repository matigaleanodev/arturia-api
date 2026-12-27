// SPDX-License-Identifier: MPL-2.0
// SPDX-FileCopyrightText: 2026 Matias Galeano

import {
  RemovalPolicy, Stack, aws_apigateway as gateway, aws_lambda as lambda, aws_logs as logs,
  aws_sns as sns, aws_sns_subscriptions as subscriptions,
} from 'aws-cdk-lib'
import type { Construct } from 'constructs'
import { alertEmailParameter } from './cost-controls.ts'
import { NAMES } from './delivery.ts'

/** Lambda logs, access logs, the turn queue and both DLQs keep 14 days (D3). */
export const LOG_RETENTION_DAYS = 14
/**
 * Explicit log group per function, deleted with the stack (D3). The runtime roles cannot create log
 * groups, so without these no function would log. JSON format with the application level at INFO (the
 * allowlist logger writes codes and identifiers only) and platform logs at WARN.
 */
export function addFunctionLogs(scope: Construct, functions: Record<string, lambda.CfnFunction>) {
  const groups: Record<string, logs.LogGroup> = {}
  for (const [name, fn] of Object.entries(functions)) {
    const group = new logs.LogGroup(scope, `Logs${name.replace(/[^A-Za-z0-9]/g, '')}`, {
      logGroupName: `/aws/lambda/${name}`, retention: logs.RetentionDays.TWO_WEEKS, removalPolicy: RemovalPolicy.DESTROY,
    })
    fn.loggingConfig = { logFormat: 'JSON', applicationLogLevel: 'INFO', systemLogLevel: 'WARN', logGroup: group.logGroupName }
    groups[name] = group
  }
  return groups
}

/** Access log fields: identifiers, route template, status and latency. No path, body, headers, identity or claims. */
export const ACCESS_LOG_FORMAT = {
  requestId: '$context.requestId',
  requestTime: '$context.requestTimeEpoch',
  httpMethod: '$context.httpMethod',
  resourcePath: '$context.resourcePath',
  status: '$context.status',
  responseLatency: '$context.responseLatency',
  integrationLatency: '$context.integration.latency',
  integrationStatus: '$context.integration.status',
  error: '$context.error.responseType',
} as const

/**
 * Stage access logs. API Gateway writes them with the account's CloudWatch role, which this stack never
 * creates: enable only after A0 confirms the role exists (D4). Execution logging and data trace stay off.
 */
export function addAccessLogs(scope: Construct, api: gateway.RestApi) {
  const group = new logs.LogGroup(scope, 'ApiAccessLogs', {
    logGroupName: NAMES.accessLogGroup, retention: logs.RetentionDays.TWO_WEEKS, removalPolicy: RemovalPolicy.DESTROY,
  })
  const stage = api.deploymentStage.node.defaultChild as gateway.CfnStage
  stage.accessLogSetting = { destinationArn: group.logGroupArn, format: JSON.stringify(ACCESS_LOG_FORMAT) }
  return group
}

/** Operational alerts topic and its email subscription. No alarm publishes to it. */
export function addAlertsTopic(stack: Stack) {
  const topic = new sns.Topic(stack, 'Alerts', { topicName: NAMES.alertsTopic, displayName: 'Arturia pilot alerts' })
  topic.addSubscription(new subscriptions.EmailSubscription(alertEmailParameter(stack, 'AlertEmail').valueAsString))
  return topic
}

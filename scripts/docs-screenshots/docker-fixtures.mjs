import { createHash } from 'node:crypto';

export const captureTime = '2026-11-29T12:35:06Z';
const now = Date.parse(captureTime);
const created = Math.floor(now / 1000) - 40 * 60;
const secondsInDay = 86400;
const mb = 1024 ** 2;
const gb = 1024 ** 3;
const digest = value => createHash('sha256').update(value).digest('hex');
const id = (name, prefix = '') => prefix + digest(name).slice(prefix.length);
const project = 'catbee-server';
const kafkaSecrets = id('kafka-secrets', 'ee2aac16753671e9');

const repositories = [
  ['mailhog/mailhog:latest', 545.6, 2190],
  ['rediscommander/redis-commander:latest', 127.2, 1825],
  ['quay.io/minio/sidekick:v7.1.2', 17.4, 400],
  ['apache/kafka:4.0.1', 591.1, 365],
  ['jaegertracing/all-in-one:latest', 117.6, 365],
  ['docker/desktop-cloud-provider-kind:v0.6.0', 584.2, 150],
  ['catbee/jaeger-auth:2.20.0', 221.2, 90],
  ['kindest/node:v1.37.0', 1331.2, 90],
  ['catbee/kafka:4.3.1', 650.4, 66],
  ['catbee/node:24', 380.4, 30],
  ['catbee/node:26', 387.7, 29],
  ['prom/prometheus:latest', 371.3, 23],
  ['alpine:latest', 12.4, 23],
  ['redis:7-alpine', 55.8, 19],
  ['postgres:17-alpine', 404.7, 10],
  ['grafana/grafana:latest', 1945.6, 9],
  ['mongo:7', 1126.4, 9],
  ['adminer:latest', 220.8, 5],
  ['nginx:alpine', 98.3, 5],
  ['mysql:8.4', 781, 4],
  ['rabbitmq:4-management-alpine', 192, 3]
];
const images = repositories.map(([tag, size, days], index) => ({
  Id: 'sha256:' + id(tag, (0x8d7e3a3d4ff3 + index * 0x58013acb).toString(16)),
  RepoTags: [tag],
  Size: Math.round(size * mb),
  Created: created - secondsInDay * days
}));
const imageByTag = Object.fromEntries(images.map(image => [image.RepoTags[0], image]));

const services = [
  ['restart-worker', 'alpine', 'paused'],
  ['log-collector', 'alpine'],
  ['session-service', 'node', 'exited'],
  ['jaeger', 'jaegertracing/all-in-one:latest', 'running', [16686, 4317, 4318, 5778, 9411, 14268]],
  ['audit-service', 'node'],
  ['report-worker', 'node'],
  ['network-monitor', 'alpine'],
  ['scheduler', 'node'],
  ['admin', 'nginx', 'running', [80]],
  ['cache-warmer', 'alpine'],
  ['status-service', 'nginx', 'running', [80]],
  ['cleanup-worker', 'alpine'],
  ['mail', 'mailhog/mailhog:latest', 'running', [1025, 8025]],
  ['server', 'node', 'running', [8888]],
  ['web', 'nginx', 'running', [6200]],
  ['api', 'node', 'running', [8080]],
  ['adminer', 'adminer:latest', 'running', [8080]],
  ['auth', 'node'],
  ['backup-service', 'alpine'],
  ['cpu-processor', 'node'],
  ['dashboard', 'nginx', 'running', [80]],
  ['email-worker', 'node'],
  ['event-gateway', 'node'],
  ['event-processor', 'node'],
  ['file-service', 'node'],
  ['gateway', 'nginx'],
  ['grafana', 'grafana/grafana:latest', 'running', [3000]],
  ['health-checker', 'alpine'],
  ['health-monitor', 'alpine'],
  ['health-service', 'nginx'],
  ['image-worker', 'alpine'],
  ['kafka', 'catbee/kafka:4.3.1', 'running', [9092, 9093]],
  ['kind-cloud-provider', 'docker/desktop-cloud-provider-kind:v0.6.0'],
  ['log-tester', 'alpine'],
  ['maintenance', 'alpine'],
  ['maintenance-job', 'alpine', 'exited'],
  ['memory-cache', 'alpine'],
  ['metrics-agent', 'alpine'],
  ['mongo', 'mongo:7'],
  ['mysql', 'mysql:8.4'],
  ['notification-worker', 'node'],
  ['order-worker', 'node'],
  ['payment-service', 'node'],
  ['postgres', 'postgres:17-alpine'],
  ['prometheus', 'prom/prometheus:latest'],
  ['rabbitmq', 'rabbitmq:4-management-alpine'],
  ['rate-limiter', 'node'],
  ['redis', 'redis:7-alpine'],
  ['redis-commander', 'rediscommander/redis-commander:latest'],
  ['report-scheduler', 'alpine'],
  ['search-service', 'node'],
  ['search-worker', 'node']
];
const shortImages = { alpine: 'alpine:latest', node: 'catbee/node:24', nginx: 'nginx:alpine', redis: 'redis:7-alpine' };
const baseContainers = [
  ['standalone-nginx', 'nginx', 'running', [80]],
  ['standalone-redis', 'redis', 'exited'],
  ...services.map(([name, ...definition]) => ['catbee-' + name, ...definition])
];
const pinnedDemoSpecs = [
  ['dev-postgres', 'postgres:17-alpine', 'running', [5432]],
  ['dev-redis', 'redis', 'running', [6379]]
];
const containers = [...baseContainers, ...pinnedDemoSpecs].map(
  ([name, imageAlias, state = 'running', ports = []], index) => {
    const image = shortImages[imageAlias] ?? imageAlias;
    const compose = index >= 2 && index < baseContainers.length;
    const pinnedDemo = index >= baseContainers.length;
    return {
      Id: id(name, (0x103cf7841a70 + index * 0x170aac45791).toString(16)),
      Names: ['/' + name],
      Image: image,
      ImageID: imageByTag[image].Id,
      Command: imageAlias === 'node' ? 'node server.js' : '/docker-entrypoint.sh',
      Created: created + index,
      State: state,
      Status:
        state === 'exited'
          ? 'Exited (0) 2 minutes ago'
          : state === 'paused'
            ? 'Up 54 seconds (Paused)'
            : 'Up 7 minutes',
      Labels: compose
        ? {
            'com.docker.compose.project': project,
            'com.docker.compose.service': name,
            'com.docker.compose.project.working_dir': '/opt/catbee-server',
            'com.docker.compose.project.config_files': '/opt/catbee-server/compose.yaml'
          }
        : {},
      Ports: ports.map(port =>
        name === 'catbee-web' || name === 'catbee-server' || pinnedDemo
          ? { PrivatePort: port === 6200 ? 80 : port, PublicPort: port, Type: 'tcp', IP: '0.0.0.0' }
          : { PrivatePort: port, Type: 'tcp' }
      )
    };
  }
);
export const containerId = name => containers.find(container => container.Names[0] === '/' + name).Id;
export const pinnedDemoContainers = pinnedDemoSpecs.map(([name]) => ({ id: containerId(name), name }));
export const imageId = tag => imageByTag[tag].Id;

const kafkaEnv = [
  'JAVA_HOME=/opt/java/openjdk',
  'JAVA_VERSION=jdk-21.0.8+9',
  'KAFKA_ADVERTISED_LISTENERS=PLAINTEXT://catbee-kafka:9092',
  'KAFKA_AUTO_CREATE_TOPICS_ENABLE=true',
  'KAFKA_CONTROLLER_LISTENER_NAMES=CONTROLLER',
  'KAFKA_CONTROLLER_QUORUM_VOTERS=1@catbee-kafka:9093',
  'KAFKA_DEFAULT_REPLICATION_FACTOR=1',
  'KAFKA_INTER_BROKER_LISTENER_NAME=PLAINTEXT',
  'KAFKA_LISTENER_SECURITY_PROTOCOL_MAP=PLAINTEXT:PLAINTEXT,CONTROLLER:PLAINTEXT',
  'KAFKA_LISTENERS=PLAINTEXT://:9092,CONTROLLER://:9093',
  'KAFKA_NODE_ID=1',
  'KAFKA_NUM_PARTITIONS=3',
  'KAFKA_OFFSETS_TOPIC_REPLICATION_FACTOR=1',
  'KAFKA_PROCESS_ROLES=broker,controller',
  'KAFKA_TRANSACTION_STATE_LOG_MIN_ISR=1',
  'KAFKA_TRANSACTION_STATE_LOG_REPLICATION_FACTOR=1',
  'LANG=en_US.UTF-8',
  'LANGUAGE=en_US:en',
  'LC_ALL=en_US.UTF-8',
  'PATH=/opt/kafka/bin:/usr/local/bin:/usr/bin:/bin'
];

export const dashboardVolume = 'catbee-server_catbee-dashboard_data';
const volumeDefinitions = [
  [kafkaSecrets, 1126.4 * mb],
  ['web_logs', 22],
  ['web_data', 1434],
  ['search-worker_data'],
  ['report-worker_data'],
  ['redis_data', 266],
  ['rabbitmq_data', 256 * 1024],
  ['prometheus_data', 2.3 * mb],
  ['postgres_data', 46.2 * mb],
  ['order-worker_data'],
  ['notification-worker_data'],
  ['mysql_data', 208.2 * mb],
  ['mongo_data', 301.1 * mb],
  ['maintenance_data'],
  ['mail_data'],
  ['log-collector_data'],
  ['kafka_data'],
  ['jaeger_data'],
  ['image-worker_data'],
  ['health-monitor_data'],
  ['grafana_data', 17 * mb],
  ['file-service_data'],
  ['email-worker_data'],
  ['dashboard_data', 1393],
  ['api_data'],
  ['admin_data'],
  ['gateway_data'],
  ['health-service_data'],
  ['metrics-agent_data'],
  ['rate-limiter_data'],
  ['server_data'],
  ['session-service_data'],
  ['audit-service_data'],
  [id('kafka-config')],
  ['backup_data'],
  ['legacy_cache', 64 * mb, 0],
  ['legacy_tmp', 0, 0]
];
const volumes = volumeDefinitions.map(([suffix, size = 0, refs = 1], index) => {
  const Name = suffix.length === 64 ? suffix : project + '_catbee-' + suffix;
  return {
    Name,
    Driver: 'local',
    Mountpoint: '/var/lib/docker/volumes/' + Name + '/_data',
    Scope: 'local',
    Labels: null,
    Options: null,
    CreatedAt: new Date((created - index) * 1000).toISOString(),
    UsageData: { Size: Math.round(size), RefCount: refs }
  };
});
const volumeByName = Object.fromEntries(volumes.map(volume => [volume.Name, volume]));
const mount = (name, destination) => ({
  Type: 'volume',
  Name: name,
  Source: volumeByName[name].Mountpoint,
  Destination: destination,
  Mode: 'rw',
  RW: true
});
const kafkaMounts = [
  mount(kafkaSecrets, '/etc/kafka/secrets'),
  mount(id('kafka-config'), '/mnt/shared/config'),
  mount('catbee-server_catbee-kafka_data', '/var/lib/kafka/data')
];

const networkIdFor = (name, prefix) => id('network-' + name, prefix);
export const composeNetwork = networkIdFor('catbee-server_default', '9a368db9a86d');
const firstNetworkServices = [
  'gateway',
  'network-monitor',
  'web',
  'admin',
  'dashboard',
  'adminer',
  'metrics-agent',
  'backup-service',
  'report-scheduler',
  'payment-service',
  'file-service',
  'api',
  'email-worker',
  'notification-worker',
  'order-worker',
  'grafana',
  'cleanup-worker',
  'scheduler'
];
const attached = names =>
  Object.fromEntries(
    names.map((name, index) => [
      containerId(name),
      { Name: name, IPv4Address: '172.19.0.' + (index + 2) + '/16', EndpointID: id(name + '-endpoint') }
    ])
  );
const networks = [
  ['kind', 'bridge', 'fc00:f853:ccd:e793::/64', 'fc00:f853:ccd:e793::1', ['catbee-kind-cloud-provider', 'catbee-web']],
  [
    'catbee-server_default',
    'bridge',
    '172.19.0.0/16',
    '172.19.0.1',
    [...firstNetworkServices, ...services.map(([name]) => name).filter(name => !firstNetworkServices.includes(name))]
      .slice(0, 50)
      .map(name => 'catbee-' + name)
  ],
  ['bridge', 'bridge', '192.168.65.0/24', '192.168.65.1', ['standalone-nginx']],
  ['none', 'null'],
  ['host', 'host']
].map(([Name, Driver, subnet, gateway, names = []], index) => ({
  Name,
  Id: Name === 'catbee-server_default' ? composeNetwork : networkIdFor(Name),
  Created: new Date((created - index * 120) * 1000).toISOString(),
  Scope: 'local',
  Driver,
  Internal: false,
  Attachable: false,
  EnableIPv4: true,
  EnableIPv6: Name === 'kind',
  Options: {},
  Labels: null,
  IPAM: { Driver: 'default', Config: subnet ? [{ Subnet: subnet, Gateway: gateway }] : [] },
  Containers: attached(names)
}));
const networkById = Object.fromEntries(networks.map(network => [network.Id, network]));

export const utilsPath = '/srv/app/node_modules/@catbee/utils';
const entry = (folder, name, size = 0, type = 'file') => ({
  name,
  path: folder.replace(/\/$/, '') + '/' + name,
  type,
  size,
  mode: type === 'directory' ? '755' : '644',
  modifiedAt: new Date(now - 9 * secondsInDay * 1000).toISOString()
});
const utilityFolders = [
  'object',
  'performance',
  'request',
  'response',
  'server',
  'stream',
  'string',
  'type',
  'types',
  'uri',
  'validation'
];
const utilityFiles = [
  ...utilityFolders.map(name => entry(utilsPath, name, 0, 'directory')),
  ...[
    ['index.cjs', 8776],
    ['index.d.ts', 1925],
    ['index.mjs', 2542],
    ['LICENSE', 1106],
    ['package.json', 5878],
    ['README.md', 9769]
  ].map(([name, size]) => entry(utilsPath, name, size))
];
const utilitySource = [
  "'use strict';",
  '',
  '// CatBee utilities shared by the API and worker services.',
  ...utilityFolders.map(name => 'var ' + name + " = require('./" + name + "/index.cjs');"),
  '',
  ...utilityFolders.flatMap(name => [
    'Object.keys(' + name + ').forEach(function (key) {',
    "  if (key !== 'default' && !Object.prototype.hasOwnProperty.call(exports, key)) {",
    '    Object.defineProperty(exports, key, {',
    '      enumerable: true,',
    '      get: function () { return ' + name + '[key]; }',
    '    });',
    '  }',
    '});',
    ''
  ])
].join('\n');
const dashboardSource = [
  '<!DOCTYPE html>',
  '<html>',
  '<head>',
  '<title>Welcome to nginx!</title>',
  '<style>',
  'html { color-scheme: light dark; }',
  'body { width: 35em; margin: 0 auto;',
  'font-family: Tahoma, Verdana, Arial, sans-serif; }',
  '</style>',
  '</head>',
  '<body>',
  '<h1>Welcome to nginx!</h1>',
  '<p>If you see this page, the nginx web server is successfully installed and working.',
  'Further configuration is required for the web server, reverse proxy,',
  'API gateway, load balancer, content cache, or other features.</p>',
  '',
  '<p>For online documentation and support please refer to',
  '<a href="https://nginx.org/">nginx.org</a>.<br/>',
  'To engage with the community, please visit',
  '<a href="https://community.nginx.org/">community.nginx.org</a>.<br/>',
  'For enterprise grade support, professional services, commercial',
  'security features and additional capabilities please refer to',
  '<a href="https://f5.com/nginx">f5.com/nginx</a>.</p>',
  '',
  '<p><em>Thank you for using nginx.</em></p>',
  '</body>',
  '</html>',
  ''
].join('\n');

const kafkaLayers = [
  ['ARG RELEASE'],
  ['ARG LAUNCHPAD_BUILD_ARCH'],
  ['LABEL org.opencontainers.image.version=22.04'],
  ['ADD file:' + id('kafka-linux') + ' in /', 83.7],
  ['CMD ["/bin/bash"]'],
  ['ENV JAVA_HOME=/opt/java/openjdk'],
  ['ENV PATH=/opt/java/openjdk/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin'],
  ['ENV LANG=en_US.UTF-8 LANGUAGE=en_US:en LC_ALL=en_US.UTF-8'],
  [
    'RUN /bin/sh -c set -eux; apt-get update; DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends curl wget gnupg fontconfig ca-certificates',
    48.4
  ],
  ['ENV JAVA_VERSION=jdk-21.0.12+8'],
  [
    'RUN /bin/sh -c set -eux; ARCH="$(dpkg --print-architecture)"; curl -fsSL "$BINARY_URL" -o /tmp/openjdk.tar.gz',
    158.2
  ],
  ['RUN /bin/sh -c set -eux; echo "Verifying install ..."; java --version; echo "Complete." # buildkit', 0.012],
  ['COPY --chmod=755 entrypoint.sh /__cacert_entrypoint.sh # buildkit', 0.012],
  ['ENTRYPOINT ["/__cacert_entrypoint.sh"]'],
  ['WORKDIR /kafka', 0.008],
  ['ARG KAFKA_VERSION=4.3.1'],
  ['ARG SCALA_VERSION=2.13'],
  ['RUN apt-get update && apt-get install -y dumb-init # buildkit', 0.64],
  ['RUN mkdir -p /opt/kafka /var/lib/kafka/data'],
  ['COPY kafka_2.13-4.3.1 /opt/kafka # buildkit', 350],
  ['ENV KAFKA_HOME=/opt/kafka'],
  ['ENV PATH=/opt/kafka/bin:$PATH'],
  ['RUN addgroup --system kafka'],
  ['RUN adduser --system --ingroup kafka kafka'],
  ['COPY server.properties /etc/kafka/server.properties'],
  ['COPY entrypoint.sh /entrypoint.sh'],
  ['RUN chmod +x /entrypoint.sh'],
  ['USER kafka'],
  ['EXPOSE 9092/tcp'],
  ['EXPOSE 9093/tcp'],
  ['VOLUME [/var/lib/kafka/data]'],
  ['WORKDIR /opt/kafka'],
  ['ENTRYPOINT ["dumb-init","--","/entrypoint.sh"]'],
  ['CMD ["kafka-server-start.sh"]']
]
  .map(([command, size = 0], index) => ({
    Id: 'sha256:' + id('layer-' + index),
    Created: created,
    CreatedBy: command.startsWith('RUN') ? command : '/bin/sh -c #(nop) ' + command,
    Size: Math.round(size * mb),
    Comment: ''
  }))
  .reverse();

const snapshots = Array.from({ length: 40 }, (_, index) => {
  const cpu = 17 + (index % 4 === 1 ? 10 * (1 - index / 100) : 0) + 5 * Math.abs(Math.sin(index * 1.36));
  return stats(
    cpu,
    151.4 + 0.6 * Math.sin(index * 2.1) + 0.3 * Math.cos(index * 0.4),
    new Date(Date.parse('2026-11-29T12:28:23Z') + index * 1000).toISOString()
  );
});

function stats(cpu, memory, read = captureTime) {
  return {
    read,
    preread: read,
    cpu_stats: { cpu_usage: { total_usage: Math.round(cpu * 100) }, system_cpu_usage: 120000, online_cpus: 12 },
    precpu_stats: { cpu_usage: { total_usage: 0 }, system_cpu_usage: 0 },
    memory_stats: { usage: Math.round(memory * mb), limit: Math.round(15.62 * gb) },
    networks: { eth0: { rx_bytes: 99840, tx_bytes: 22016 } },
    blkio_stats: {
      io_service_bytes_recursive: [
        { op: 'Read', value: Math.round(93.1 * mb) },
        { op: 'Write', value: Math.round(3.4 * mb) }
      ]
    }
  };
}

const diagnostics = [
  [
    'DEBUG',
    'DATABASE',
    "Executed SELECT * FROM containers WHERE status='running' (3.8ms) | Docs: https://catbee.in/docs/database"
  ],
  ['WARN', 'CACHE', 'Redis memory at 85% capacity | Eviction: allkeys-lru | Prometheus: http://localhost:9090/graph'],
  [
    'INFO',
    'DEPLOY',
    'Container catbee-web:v4.2.1 online at http://localhost:6200 | Commit: https://github.com/catbee-technologies/catbee-container-studio'
  ],
  [
    'ERROR',
    'GATEWAY',
    '502 Bad Gateway connecting to upstream http://catbee-auth:8081 | Troubleshoot: https://catbee.in/troubleshoot/gw-502'
  ],
  [
    'TRACE',
    'WEBHOOK',
    "Event 'container.state_changed' delivered to https://catbee.in/webhooks/receiver | Status: 204 No Content"
  ],
  ['FATAL', 'SECURITY', 'Blocked unauthorized root access attempt | Advisory: https://catbee.in/security/advisories'],
  ['DEBUG', 'STORAGE', 'Backup catbee-db-20261129.tar.gz uploaded to https://storage.catbee.in/backups/ | Size: 412MB'],
  ['INFO', 'AUTH', 'Session issued for demo@catbee.in | Auth docs: https://catbee.in/docs/authentication'],
  [
    'INFO',
    'DOCKER',
    'Engine healthy | Active containers: 24, Paused: 0, Stopped: 1 | UI: http://localhost:4281/containers'
  ],
  ['DEBUG', 'KAFKA', "Consumer group 'catbee-events' rebalanced on topic 'system.telemetry' (partitions=3)"],
  ['WARN', 'SSL', 'TLS certificate expires in 14 days | Renewal guide: https://catbee.in/docs/ssl-renewal'],
  ['INFO', 'HTTP', 'POST https://api.catbee.in/v1/workloads/scale → 201 Created (112ms)'],
  ['TRACE', 'POSTGRES', 'Pool stats: active=6, idle=14, max=20 | Latency: 8.9ms'],
  ['ERROR', 'WORKER', 'Job timed out after 30000ms | Incident: https://status.catbee.in/incidents/worker-42'],
  ['INFO', 'WS', 'Realtime socket connected | Total clients: 43 | Endpoint: ws://localhost:3000/realtime'],
  ['DEBUG', 'CONFIG', 'Hot-reload triggered for /etc/catbee/config.yaml | Version: 2026.09.2']
];
const color = { DEBUG: 37, WARN: 33, INFO: 32, ERROR: 31, TRACE: 36, FATAL: 35 };
const ansi = (code, text) => `\x1b[${code}m${text}\x1b[0m`;
const banner = [
  '   ____      _   ____                  ____            _        _                 ____  _             _ _       ',
  '  / ___|__ _| |_| __ )  ___  ___      / ___|___  _ __ | |_ __ _(_)_ __   ___ _ __/ ___|| |_ _   _  __| (_) ___  ',
  " | |   / _` | __|  _ \\/ _ \\/ _ \\    | |   / _ \\| '_ \\| __/ _` | | '_ \\ / _ \\ '__\\___ \\| __| | | |/ _` | |/ _ \\ ",
  ' | |__| (_| | |_| |_) |  __/  __/    | |__| (_) | | | | || (_| | | | | |  __/ |   ___) | |_| |_| | (_| | | (_) |',
  '  \\____\\__,_|\\__|____/ \\___|\\___|     \\____\\___/|_| |_|\\__\\__,_|_|_| |_|\\___|_|  |____/ \\__|\\__,_|\\__,_|_|\\___/ '
];
const diagnosticLog =
  [
    ansi(36, '='.repeat(115)),
    ...banner.map(line => ansi('38;5;75', line)),
    ansi(36, '='.repeat(115)),
    'CatBee Container Studio - Visual Log & Link Diagnostics',
    'Documentation : https://catbee.in/docs/containers',
    'GitHub Repo   : https://github.com/catbee-technologies/catbee-container-studio',
    'Status Page   : https://status.catbee.in',
    'Local UI      : http://localhost:4281',
    ansi(36, '='.repeat(115)),
    '',
    ...diagnostics.map(
      ([level, area, message], index) =>
        '[2026-11-29T06:37:' +
        (40 + index) +
        '.542Z]  ' +
        level.padEnd(5) +
        '  [' +
        area +
        ']  \x1b[' +
        color[level] +
        'm' +
        message +
        '\x1b[0m'
    )
  ].join('\n') + '\n';
const serviceMessages = {
  'memory-cache': 'service=memory-cache allocated_mb=384 status=active',
  'backup-service':
    'service=backup-service operation=database_backup target=object-storage status=completed size=234MB',
  'file-service': 'service=file-service operation=storage_sync files=22 status=success',
  api: 'service=api request_id=req_892 method=GET endpoint=/api/containers status=200 latency=41ms',
  'event-processor': 'service=event-processor topic=application.events event=processed offset=24913',
  web: '172.19.0.4 - - [29/Nov/2026:12:35:06 +0000] "GET / HTTP/1.1" 200 896 "-" "Mozilla/5.0"',
  'log-collector': '[Log Collector] Batch 299 (processed) → Destination: https://logs.catbee.in/ingest/batch',
  'health-checker': 'service=health-checker target=health-service status=healthy'
};
const serviceLog = (container, count) => {
  const name = container.Names[0].replace('/catbee-', '').replace('/', '');
  return (
    Array.from({ length: count }, (_, index) => {
      const message =
        serviceMessages[name] ??
        'service=' +
          name +
          ' operation=' +
          ['process_batch', 'sync_records', 'refresh_cache'][index % 3] +
          ' status=success duration=' +
          (16 + ((index * 23) % 340)) +
          'ms';
      const time = new Date(now - ((count - index) * 3 + (Number.parseInt(container.Id.slice(-3), 16) % 70)) * 1000);
      return '[' + time.toISOString().replace('.000Z', '+00:00') + '] INFO ' + message;
    }).join('\n') + '\n'
  );
};

const globalLogTail = [
  ['memory-cache', 'INFO', serviceMessages['memory-cache']],
  ['backup-service', 'INFO', serviceMessages['backup-service']],
  ['file-service', 'INFO', serviceMessages['file-service']],
  ['api', 'INFO', serviceMessages.api],
  ['event-processor', 'INFO', serviceMessages['event-processor']],
  ['cpu-processor', 'INFO', 'service=cpu-processor batch=completed status=success'],
  ['web', '', serviceMessages.web],
  ['network-monitor', 'INFO', 'service=network-monitor target=catbee-web request=health status=success'],
  ['memory-cache', 'INFO', serviceMessages['memory-cache']],
  ['order-worker', 'INFO', 'service=order-worker queue=orders event=order_processed status=success duration=182ms'],
  ['grafana', '', 'logger=cleanup level=info msg="Completed cleanup jobs" duration=13.64ms'],
  ['audit-service', 'AUDIT', 'user=system action=UPDATE resource=container/1602 result=success'],
  [
    'log-collector',
    'INFO',
    '[Log Collector] Batch #297 ' +
      ansi(32, '(processed)') +
      ' → Destination: https://logs.catbee.in/ingest/batch-297 | Docs: https://catbee.in/docs/logging'
  ],
  ['health-service', '', '::1 - - [29/Nov/2026:12:48:45 +0000] "GET / HTTP/1.1" 200 896 "-" "Wget"'],
  [
    'event-gateway',
    'INFO',
    'service=event-gateway event=published topic=application-events partition=2 status=success'
  ],
  ['metrics-agent', 'INFO', 'service=metrics-agent metrics_collected=129 scrape_duration=176ms'],
  [
    'log-tester',
    'INFO',
    '[DEPLOY] ' +
      ansi(32, 'Container catbee-web:v4.2.1 online') +
      ' at http://localhost:6200 | Commit: https://github.com/catbee-technologies/catbee-container-studio'
  ],
  ['search-service', 'INFO', 'service=search-service query=container status=200 results=29 latency=78ms'],
  ['memory-cache', 'WARN', ansi(33, 'Cache usage reached 85%') + ' | Metrics: http://localhost:9090/graph'],
  ['payment-service', 'INFO', 'service=payment-service transaction=txn-110927 status=authorized amount=447.00'],
  ['grafana', '', 'logger=plugins.update.checker level=info msg="Update check succeeded" duration=477.997ms'],
  [
    'grafana',
    '',
    'logger=plugins.update.checker level=info msg="Flag evaluation succeeded" flag=pluginsAutoUpdate value=false'
  ],
  ['auth', 'INFO', 'service=auth event=token_validation status=success'],
  ['rate-limiter', 'INFO', 'service=rate-limiter requests=378 allowed=152 rejected=0'],
  ['notification-worker', 'INFO', 'service=notification-worker queue=notifications channel=email status=delivered'],
  ['cpu-processor', 'INFO', 'service=cpu-processor batch=completed status=success'],
  ['web', '', serviceMessages.web],
  ['network-monitor', 'INFO', 'service=network-monitor target=catbee-web request=health status=success'],
  ['image-worker', 'INFO', 'service=image-worker queue=image-processing event=thumbnail_generated format=webp'],
  ['memory-cache', 'INFO', serviceMessages['memory-cache']],
  ['api', 'INFO', 'service=api request_id=req_893 method=GET endpoint=/api/containers status=200 latency=163ms'],
  [
    'log-tester',
    'ERROR',
    '[GATEWAY] ' +
      ansi(31, '502 Bad Gateway connecting to upstream') +
      ' http://catbee-auth:3801 | Troubleshoot: https://catbee.in/troubleshoot/err-502 | Status: https://status.catbee.in'
  ],
  ['event-processor', 'INFO', 'service=event-processor topic=application-events event=processed offset=7920'],
  ['health-service', '', '172.19.0.32 - - [29/Nov/2026:12:48:47 +0000] "GET / HTTP/1.1" 200 896 "-" "Wget"'],
  ['health-checker', 'INFO', serviceMessages['health-checker']]
].map(([service, level, message], index) => {
  const timestamp = new Date(Date.parse('2026-11-29T12:48:43Z') + Math.floor(index / 8) * 1000).toISOString();
  return {
    containerId: containerId('catbee-' + service),
    timestamp,
    line: level
      ? `[${timestamp.replace('.000Z', '+00:00')}] ${Object.hasOwn(color, level) && level !== 'INFO' ? ansi(color[level], level) : level} ${message}`
      : message
  };
});

const terminal = [
  '/ # ls',
  'bin                    \x1b[32mdocker-entrypoint.sh\x1b[0m   lib        opt        run        sys        var',
  'dev                    etc                   media      proc       sbin       tmp',
  'docker-entrypoint.d    home                  mnt        root       srv        usr',
  '/ # ls etc',
  'alpine-release     fstab              inittab            \x1b[36mmtab\x1b[0m               passwd-             security',
  'apk                group              issue              network            periodic            services',
  'busybox-paths.d    group-             logrotate.d        nginx              profile             shadow',
  'ca-certificates    hostname           modules            os-release         resolv.conf         ssl',
  'conf.d             hosts              modules-load.d     passwd             secfixes.d          ssl1.1',
  '/ # ls etc/fonts/',
  'conf.d  fonts.conf',
  '/ # ls etc/apk/',
  'arch    keys    protected_paths.d    repositories    world',
  '/ # ls etc/apk/keys/',
  'alpine-devel@lists.alpinelinux.org-4a6a0840.rsa.pub',
  'alpine-devel@lists.alpinelinux.org-6165ee59.rsa.pub',
  'alpine-devel@lists.alpinelinux.org-61666e3f.rsa.pub',
  '/ # cat etc/alpine-release',
  '3.22.2',
  '/ # cat /etc/nginx/conf.d/default.conf',
  'server {',
  '    listen       80;',
  '    server_name  localhost;',
  '',
  '    location / {',
  '        root   /usr/share/nginx/html;',
  '        index  index.html index.htm;',
  '    }',
  '}',
  '/ # '
].join('\r\n');

const structuredDemoLog =
  [
    {
      timestamp: '2026-11-29T12:34:41.104Z',
      level: 'trace',
      service: 'catbee-api',
      span: 'pg.pool.acquire',
      waitMs: 0.8
    },
    {
      timestamp: '2026-11-29T12:34:43.218Z',
      level: 'debug',
      service: 'catbee-api',
      cache: 'redis',
      key: 'containers:list',
      hit: true,
      ttlSec: 30
    },
    {
      timestamp: '2026-11-29T12:34:45.490Z',
      level: 'info',
      service: 'catbee-api',
      http: { method: 'POST', path: '/v1/deployments', status: 201 },
      durationMs: 42
    },
    {
      timestamp: '2026-11-29T12:34:47.805Z',
      level: 'warn',
      service: 'catbee-api',
      rateLimit: { client: '172.19.0.14', remaining: 4, resetSec: 12 },
      message: 'Approaching burst threshold'
    },
    {
      timestamp: '2026-11-29T12:34:49.112Z',
      level: 'error',
      service: 'catbee-api',
      message: 'Upstream gateway timeout',
      error: {
        code: 'ETIMEDOUT',
        upstream: 'catbee-auth:3801',
        retry: { attempt: 3, maxAttempts: 3, backoffMs: 1500 }
      }
    },
    {
      timestamp: '2026-11-29T12:34:51.009Z',
      level: 'fatal',
      service: 'catbee-api',
      component: 'health-probe',
      status: 'unhealthy',
      action: 'restart_scheduled'
    },
    {
      timestamp: '2026-11-29T12:34:53.400Z',
      level: 'info',
      service: 'catbee-api',
      message: 'Circuit breaker closed',
      upstream: 'catbee-auth:3801',
      latencyMs: 18
    }
  ]
    .map(entry => JSON.stringify(entry))
    .join('\n') + '\n';

export function dockerFixture(route) {
  const containersList = route === '/containers';
  const popoutLogs = route.startsWith('/popout/');
  const globalLogs = route === '/logs';
  const networkDetails = route === '/networks/' + composeNetwork;
  const pinnedNames = new Set(pinnedDemoContainers.map(pin => '/' + pin.name));
  const baseOnlyContainers = containers.filter(container => !pinnedNames.has(container.Names[0]));
  const containersById = new Map(containers.map(container => [container.Id, container]));
  const visibleContainers = networkDetails
    ? Object.keys(networkById[composeNetwork].Containers).map(id => {
        const container = containersById.get(id);
        return { ...container, Status: container.State === 'running' ? 'Up 30 minutes' : container.Status };
      })
    : containersList
      ? containers
      : baseOnlyContainers;
  const serverId = containerId('catbee-server');
  const logTesterId = containerId('catbee-log-tester');
  const kafkaId = containerId('catbee-kafka');
  const dashboardId = containerId('catbee-dashboard');
  const webId = containerId('catbee-web');
  const apiId = containerId('catbee-api');
  const postgresId = containerId('dev-postgres');
  const redisPinnedId = containerId('dev-redis');
  const highlights = {
    [serverId]: [18.67, 151.8],
    [kafkaId]: [0.73, 579.9],
    [logTesterId]: [0, 644 / 1024],
    [webId]: [0.02, 19.4],
    [postgresId]: [0.42, 48.6],
    [redisPinnedId]: [0.15, 14.2]
  };
  return {
    globalTail: globalLogs ? globalLogTail : [],
    logs: Object.fromEntries(
      containers.map(container => [
        container.Id,
        popoutLogs && container.Id === apiId
          ? structuredDemoLog
          : container.Id === logTesterId
            ? diagnosticLog
            : serviceLog(container, globalLogs ? 430 : 30)
      ])
    ),
    snapshots,
    terminal,
    values: {
      serverId,
      'docker:engine:ping': true,
      'docker:engine:events': null,
      'docker:engine:info': { NCPU: 12, MemTotal: Math.round(15.62 * gb), ServerVersion: '29.9.3' },
      'docker:engine:version': { Version: '29.9.3', Os: 'linux', Arch: 'amd64', ApiVersion: '1.54' },
      'docker:containers:list': visibleContainers,
      'docker:containers:inspect': Object.fromEntries(
        containers.map(container => {
          const kafka = container.Id === kafkaId;
          const mounts = kafka
            ? kafkaMounts
            : container.Id === dashboardId
              ? [mount(dashboardVolume, '/usr/share/nginx/html')]
              : [];
          const exposed = Object.fromEntries(container.Ports.map(port => [port.PrivatePort + '/tcp', {}]));
          const ports = Object.fromEntries(
            container.Ports.map(port => [
              port.PrivatePort + '/tcp',
              port.PublicPort ? [{ HostIp: port.IP, HostPort: String(port.PublicPort) }] : null
            ])
          );
          return [
            container.Id,
            {
              Id: container.Id,
              Name: container.Names[0],
              Image: container.ImageID,
              Created: new Date(container.Created * 1000).toISOString(),
              Mounts: mounts,
              Config: {
                Image: container.Image,
                Labels: container.Labels,
                Env: kafka ? kafkaEnv : ['NODE_ENV=production'],
                Volumes: Object.fromEntries(mounts.map(item => [item.Destination, {}])),
                ExposedPorts: exposed
              },
              HostConfig: { RestartPolicy: { Name: container.Id === serverId ? 'no' : 'unless-stopped' } },
              NetworkSettings: { Ports: ports },
              State: {
                Status: container.State,
                Running: container.State !== 'exited',
                Paused: container.State === 'paused',
                StartedAt: new Date(now - 7 * 60 * 1000).toISOString()
              }
            }
          ];
        })
      ),
      'docker:containers:stats': Object.fromEntries(
        containers.map((container, index) => [
          container.Id,
          stats(
            ...(highlights[container.Id] ?? [
              index % 4 === 0 ? 0.09 * index : 0,
              index < 2 ? 10.11 : 0.5 + (index % 11) * 1.3
            ])
          )
        ])
      ),
      'docker:images:list': images.map(image => ({
        ...image,
        Containers: containers.filter(container => container.ImageID === image.Id).length
      })),
      'docker:images:inspect': Object.fromEntries(
        images.map(image => [
          image.Id,
          {
            ...image,
            Created: new Date(image.Created * 1000).toISOString(),
            Os: 'linux',
            Architecture: 'amd64',
            Config:
              image.RepoTags[0] === 'catbee/kafka:4.3.1'
                ? { Entrypoint: ['dumb-init', '--', '/entrypoint.sh'] }
                : { ExposedPorts: { '5432/tcp': {} } }
          }
        ])
      ),
      'docker:images:history': kafkaLayers,
      'docker:volumes:list': { Volumes: volumes },
      'docker:volumes:inspect': volumeByName,
      'docker:volumes:usage': Object.fromEntries(volumes.map(volume => [volume.Name, volume.UsageData])),
      'docker:volumes:files:list': [entry('/', '50x.html', 497), entry('/', 'index.html', 896)],
      'docker:volumes:files:read': dashboardSource,
      'docker:containers:files:list': Object.fromEntries([
        ...utilsPath
          .split('/')
          .filter(Boolean)
          .map((name, index, parts) => {
            const folder = '/' + parts.slice(0, index).join('/');
            return [folder, [entry(folder, name, 0, 'directory')]];
          }),
        [utilsPath, utilityFiles]
      ]),
      'docker:containers:files:read': utilitySource,
      'docker:networks:list': networks,
      'docker:networks:inspect': networkById
    }
  };
}

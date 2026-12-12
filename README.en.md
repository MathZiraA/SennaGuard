# SennaGuard — AI-assisted NOC for Fiber/Radio Link Redundancy

**Your network always up. And under control.**

English · [Português](README.md)

![Debian 12](https://img.shields.io/badge/Debian-12-A81D33?logo=debian&logoColor=white)
![Zabbix 7.0 LTS](https://img.shields.io/badge/Zabbix-7.0_LTS-D40000?logo=zabbix&logoColor=white)
![Grafana](https://img.shields.io/badge/Grafana-dashboards-F46800?logo=grafana&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-backend-009688?logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React_19-TypeScript-3178C6?logo=react&logoColor=white)
![RouterOS 7](https://img.shields.io/badge/MikroTik-RouterOS_7-293239?logo=mikrotik&logoColor=white)
![License: MIT](https://img.shields.io/badge/License-MIT-2f2f2f)

**SennaGuard** is a Network Operations Center (NOC) that monitors the **fiber/radio** redundancy between two sites, detects failover within seconds and investigates every incident with an AI-assisted analyst. Built as a capstone project (SENAI, 2026) on the same stack as a production environment: Zabbix 7.0, Grafana, a custom web console (SennaGuard) and MikroTik routers on a real test bench.

![NOC console — live link view](docs/img/painel.jpg)

## Overview

Headquarters and Branch are connected by two paths under OSPF: **fiber** (cost 10) carries the traffic and **radio** (cost 100) takes over when the fiber degrades or goes down. The NOC instruments this link end to end — from SNMP polling and reachability probes to the e-mail alert — and measures, on every outage, exactly how long the network takes to converge on the backup path.

Three pillars:

- **Observability.** Zabbix 7.0 polls SNMP and pings each link; a dedicated 1-second probe detects an outage in ~2 s. Zabbix and Grafana dashboards (TV mode) show the live state.
- **AI-assisted response.** When an incident opens, an LLM-based analyst investigates Zabbix and MikroTik through read-only tools and delivers a timeline, probable cause, impact and recommended actions.
- **Operations.** The SennaGuard console brings together alerts, SLA-tracked tickets, maintenance windows, configuration backups and failover tests, with role-based access.

## Architecture

![NOC architecture, from link to alert](docs/arquitetura.png)

The server is a Debian 12 VM on VMware ESXi, on the Headquarters LAN. Zabbix detects the outage and fires the alert; in parallel it triggers the AI analyst, which investigates and posts its report back to the event — sent as a second e-mail. No script carries hard-coded addresses: topology and credentials live in `/etc/noc/noc.conf` and `chmod 600` files, outside the repository.

| Folder | Responsibility |
| --- | --- |
| [`noc/`](noc) | Zabbix orchestration via API, AI analyst service, dashboards and tickets (Python) |
| [`sennaguard/`](sennaguard) | NOC web console — FastAPI API + React/TypeScript UI |
| [`routeros/`](routeros) | MikroTik and switch configuration (OSPF, netwatch, firewall, WAN redundancy) |
| [`infra/`](infra) | Supporting infrastructure: bench, Grafana provisioning, server hardening and system units |
| [`instalacao/`](instalacao) | Installers and deployment guides for a fresh server |
| [`docs/`](docs/DOCUMENTACAO.md) | Technical reference documentation and the project presentation |
| [`arquivo/`](arquivo) | Legacy material kept for historical reference |

Full technical documentation (in Portuguese) is in [`docs/DOCUMENTACAO.md`](docs/DOCUMENTACAO.md).

## Capabilities

**Monitoring and detection**
- SNMP on the branch router and antennas; ping each link every 5 s and the remote LAN every 1 s.
- One `/32` loopback per router as OSPF router-id and monitoring target, reachable over fiber or radio.
- Nine triggers that tell apart fiber down with radio taking over, radio down, branch isolated, slow failover and flapping fiber — and anticipate an outage when the radio starts degrading.
- Failover timed in seconds on every event.

**Incident response**
- AI analyst (Google Gemini) with six read-only tools over Zabbix and MikroTik.
- Automatic tickets (`NOC-xxx`) for outages longer than 1 h, with a formal e-mail to the customer.
- Ticket log chained with **SHA-256**, with integrity verification.

**Operations (SennaGuard)**
- Role-based access (Administrator, Analyst, Operator, Customer), enforced server-side.
- Daily router configuration backups, with diffs between versions explained by AI.
- Approved failover tests, scheduled maintenance, knowledge base, Telegram notifications, SLA reports in PDF and TV mode.

## Stack

| Layer | Technology |
| --- | --- |
| Monitoring | Zabbix 7.0 LTS, SNMP, Grafana |
| Server | Debian 12 on VMware ESXi, Apache + HTTPS with private CA |
| Backend | Python, FastAPI, SQLite |
| Frontend | React 19, TypeScript, Tailwind CSS, Vite |
| AI | Google Gemini (read-only tools) |
| Network | MikroTik hEX S (RouterOS 7), Ubiquiti PowerBeam M5, OSPF |

## Results on a real bench

Validated with two MikroTik hEX S (RouterOS 7.24.5) and two Ubiquiti PowerBeam M5 antennas:

| Metric | Result |
| --- | --- |
| Fiber latency (sfp1) | ~0.6 ms, stable OSPF |
| Radio link (ether1) | −53/−52 dBm signal, 0% loss, 6.4 ms |
| Failover convergence | **3.9 s** from fiber loss until radio takes over |
| Return to fiber | no loss |

## On the bench

Shown at **Integra SENAI 2026** (São Paulo Hub · FIESP/SENAI): two MikroTik routers, two Ubiquiti antennas, a managed switch and the Dell server running the NOC.

<p align="center">
  <img src="docs/img/bancada/bancada-frente.jpg" width="49%" alt="SennaGuard bench: console, routers, antennas, switch and server">
  <img src="docs/img/bancada/matheus-bancada.jpg" width="49%" alt="Matheus Ziravello at the SennaGuard bench">
</p>

## Team

Built by a team of 6 in about 2 months, in the Computer Networks Technician program at SENAI São Caetano do Sul (Cyber & AI). Approved as capstone project.

| Member | Role |
| --- | --- |
| [Matheus Ziravello](https://www.linkedin.com/in/matheusziravello) | Project lead · SennaGuard platform (FastAPI/React) · network (MikroTik, OSPF) · Zabbix · AI analyst |
| Henrique Piffer | Development and deployment |
| Isabelly Mendes | Development and deployment |
| Pedro Henrique | Development and deployment |
| Denzel | Development and deployment |
| Guilherme Antony | Development and deployment |

## Roadmap

- **High availability** for the NOC itself: VM replica and off-server backups.
- **SNMPv3** with authentication and privacy, replacing v2c.
- **Segmented** management plane on a dedicated VLAN.
- **Server self-monitoring** and DoS hardening on the web layer.

## Security

No password, token or key is versioned. Credentials live in `chmod 600` files on the server; RouterOS scripts use placeholders. The console uses HTTPS with a private CA, `HttpOnly`/`SameSite` sessions, login throttling and server-side role authorization.

## License

Distributed under the [MIT](LICENSE) license.

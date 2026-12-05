# InfraLab — Open-Source Infrastructure Engineering Simulation Platform

**InfraLab** is an open-source, interactive infrastructure engineering platform designed to help students, developers, system administrators, DevOps engineers, security professionals and technology enthusiasts learn, experiment with, operate and troubleshoot complex IT environments.

It provides a real-time simulated infrastructure ecosystem that brings together cloud computing, operating systems, networking, virtualization, containers, Kubernetes, DevOps, CI/CD, infrastructure as code, databases, storage, cybersecurity, automation and observability in one integrated environment.

Unlike conventional learning platforms that rely on isolated tutorials or static demonstrations, InfraLab provides an interconnected operational environment. Users can interact with infrastructure through a built-in engineering terminal, execute commands, configure services, deploy applications, manage resources, investigate failures and observe the resulting changes across the platform.

## Core Capabilities

- **Infrastructure Simulation:** Explore and manage simulated cloud, enterprise and on-premises infrastructure, including compute, storage, networking, virtualization and container environments.
- **Provider-Specific Environments:** Learn provider-native concepts, interfaces, resource models and operational workflows inspired by AWS, Google Cloud, Microsoft Azure, IBM Cloud, Cisco, Palo Alto Networks and other technology ecosystems.
- **Built-in Engineering Terminal:** Work with simulated Linux and Windows environments, networking utilities, cloud CLIs, Kubernetes, Docker, Terraform, Ansible, databases and other engineering tools.
- **Live Pipeline Visualization:** Monitor interactive CI/CD and infrastructure workflows through real-time execution graphs, job dependencies, streaming logs, deployment states and failure analysis.
- **DevOps and Automation:** Experiment with CI/CD, infrastructure as code, configuration management, deployment strategies and automated operations.
- **Cybersecurity:** Explore identity and access management, network security, firewalls, security monitoring, vulnerability assessment, incident response and defensive security workflows.
- **Observability and Reliability:** Investigate infrastructure through synchronized metrics, logs, traces, events, alerts and operational insights.
- **Dynamic Documentation:** Automatically generate and update technical documentation based on the current simulated infrastructure, configurations, execution history and operational events.
- **Learning Workspace:** Access structured practical labs, technical documentation, notebooks, exercises and assessments.
- **Interactive Visualization:** Explore infrastructure topology, resource relationships, execution flows and system behaviour through browser-based interfaces and optional Unreal Engine visualization.

## Unified Simulation Architecture

InfraLab is built around one authoritative simulation environment (`runtime/simulation-core`). Infrastructure resources, services, configurations, pipelines and operational events are represented through a shared, deterministic state model and append-only versioned event journal.

Changes made through the terminal, dashboards or pipeline interface update this shared state. The resulting events synchronize infrastructure visualizations (2D, Three.js 3D topology, and regional maps), telemetry, execution records, operational documentation and learning activities.

Provider-specific environments preserve the operational concepts and behaviours of the technologies they represent. InfraLab simulates these environments; it does not claim to provision or operate actual third-party cloud infrastructure.

## Open-Source and Accessible by Design

InfraLab is licensed under the **GNU General Public License v3.0** (`LICENSE`). Its core simulation experience does not require paid cloud subscriptions, mandatory external infrastructure or real cloud provisioning.

## Vision

To make infrastructure engineering accessible through a unified, interactive and realistic simulation environment where anyone can learn how modern technology systems are designed, deployed, operated, secured, monitored and maintained.

**InfraLab aims to bring the experience of an entire IT infrastructure engineering environment into one open-source platform.**

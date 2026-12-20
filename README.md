# BlanketRun

### Give More. Waste Less.

BlanketRun is a donation and resource-management platform that connects donors, NGOs, shelters, and volunteers to ensure that essential resources reach the communities that need them.

The platform provides a centralized system to manage donations, publish requirements, coordinate pickups, track inventory, and facilitate resource distribution. By making the donation process more organized and transparent, BlanketRun aims to reduce resource wastage and encourage community participation.

## Key Features

- **User Authentication:** Registration and login for different user roles.
- **Organization Verification:** Verification of NGOs and shelters to establish trust and accountability.
- **Multi-Category Donations:** Support for donations across clothes, blankets, food, books, and essentials.
- **Donation Management:** Create, manage, and track donation listings.
- **Need/Request Management:** NGOs and shelters can publish and manage their resource requirements.
- **Smart Matching:** Match available donations with relevant organizational requirements.
- **Pickup Coordination:** Enable volunteers to claim and coordinate donation collection tasks.
- **Delivery Confirmation:** Track and confirm successful collection and delivery of resources.
- **Inventory Management:** Maintain records of received resources and available stock.
- **Admin Dashboard:** Manage users, verify organizations, and monitor platform activities.
- **Location-Based Discovery:** Connect nearby donors, organizations, and available resources.
- **Event Food Rescue:** Redirect surplus food from events to organizations and communities in need.
- **Notifications:** Keep participants updated about important activities and status changes.

## User Roles

BlanketRun supports five user roles, each with dedicated functionalities:

| User Role | Responsibilities |
|---|---|
| **Donor** | Create donations, manage listings, and track donation status. |
| **NGO** | Accept donations, manage inventory, publish requirements, and coordinate distribution. |
| **Shelter** | Request essential resources and confirm receipt of donations. |
| **Volunteer** | Claim pickup tasks, collect donations, and confirm deliveries. |
| **Administrator** | Verify organizations, manage users, and monitor platform activities. |

## Technology Stack

### Frontend
- React.js
- Vite
- JavaScript
- CSS

### Backend
- Node.js
- AWS Lambda
- Amazon API Gateway

### Database
- Amazon DynamoDB

### Authentication
- Amazon Cognito

### Storage
- Amazon S3

### Location Services
- Amazon Location Service

## System Architecture

BlanketRun is designed around a serverless AWS architecture.

- **React + Vite:** Handles the frontend interface and user interactions.
- **Amazon Cognito:** Provides user authentication and identity management.
- **Amazon API Gateway:** Manages communication between the frontend and backend.
- **AWS Lambda:** Executes backend logic and application operations.
- **Amazon DynamoDB:** Stores user, organization, donation, request, and inventory data.
- **Amazon S3:** Stores uploaded images and organization verification documents.
- **Amazon Location Service:** Supports location-based discovery and coordination.

## Database Entities

The platform uses the following primary entities to manage its data:

- Users
- Organizations
- Donations
- Requests
- Matches
- Pickup Tasks
- Inventory
- Distribution Records

These entities support donation tracking, resource allocation, inventory management, and distribution workflows.

## Project Objective

BlanketRun aims to transform the way communities participate in donation and resource sharing by making the process more accessible, organized, and transparent.

By bringing donors, NGOs, shelters, and volunteers together on one platform, BlanketRun helps turn unused resources into meaningful support for those who need them.

---

**BlanketRun — Give More. Waste Less.**

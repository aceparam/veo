# Spec Delta

## Purpose

The pages anyone can read without signing in, which introduce the product and
will later carry legal documents and editorial content, kept fast enough for a
low-cost phone on a slow connection.

## ADDED Requirements

### Requirement: Landing page
Surface: web. The public site SHALL serve a landing page at its root that
states what the product is and who it is for. The page SHALL be readable
without signing in and without client-side scripts having run.

#### Scenario: First visit
- **WHEN** a person opens the site root
- **THEN** they see the product description without being asked to sign in

#### Scenario: Scripts unavailable
- **WHEN** the page is loaded with scripts disabled or before they have loaded
- **THEN** the product description is still visible

### Requirement: Unknown pages
Surface: web. The public site SHALL answer a path it does not serve with a
not-found page that offers a link back to the landing page.

#### Scenario: Mistyped address
- **WHEN** a person opens a path that does not exist
- **THEN** the site responds with status 404 and a page linking to the landing page

### Requirement: No personal data collected
Surface: web. The public site SHALL NOT set cookies, load third-party scripts
or collect personal data. Any later change that adds such collection must
state what is collected and why.

#### Scenario: Visit leaves no trace
- **WHEN** a person loads the landing page
- **THEN** no cookie is set and no request is made to a third-party host

### Requirement: Indexing limited to public pages
Surface: web. Only pages explicitly marked as public content SHALL be
indexable by search engines. Every other route on the site SHALL instruct
search engines not to index it.

#### Scenario: Landing page
- **WHEN** a search engine requests the landing page
- **THEN** the page permits indexing

#### Scenario: Route not marked public
- **WHEN** a search engine requests a route that is not marked as public content
- **THEN** the response instructs it not to index the page

### Requirement: Performance budget
Surface: web. The landing page SHALL meet these budgets under the standard
mobile test profile (slow 4G, mid-range phone): largest content visible within
2.5 seconds, layout shift no greater than 0.1, blocking time no greater than
200 milliseconds, and no more than 170 kilobytes of compressed script on first
load. A change that exceeds a budget SHALL fail the automated check.

#### Scenario: Within budget
- **WHEN** the automated performance check runs against the landing page
- **THEN** every measured value is within its budget and the check passes

#### Scenario: Budget exceeded
- **WHEN** a change pushes first-load script above 170 kilobytes compressed
- **THEN** the automated check fails and reports the measured size

### Requirement: Accessibility
Surface: web. The public site SHALL conform to WCAG 2.2 level AA: text
contrast of at least 4.5 to 1, a logical heading structure, a declared page
language, full keyboard operation with visible focus, and a readable layout at
200 percent text size.

#### Scenario: Automated accessibility check
- **WHEN** the automated accessibility check runs against the landing and not-found pages
- **THEN** it reports no violations

#### Scenario: Enlarged text
- **WHEN** the browser text size is set to 200 percent
- **THEN** the landing page remains readable without horizontal scrolling

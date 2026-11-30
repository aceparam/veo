# member-app-shell Specification

## Purpose

The frame of the member app on Android, web and iOS: how it starts, learns its
configuration, behaves when it is out of date or cannot reach the service, and
meets the accessibility needs of members aged roughly 40 to 65.

## Requirements

### Requirement: Start-up
Surface: both. On launch the app SHALL request its configuration from the API
and then show the home screen. Until member features exist, the home screen
SHALL show the product name and a short statement that the service is being
prepared.

#### Scenario: Successful start
- **WHEN** a person opens the app and the API is reachable
- **THEN** the app shows the home screen

#### Scenario: Start with a slow connection
- **WHEN** the configuration request has not completed
- **THEN** the app shows a loading state that a screen reader announces
- **AND** the request is abandoned after a fixed timeout instead of waiting indefinitely

### Requirement: Update required
Surface: mobile. When the API reports that the installed version is no longer
supported, or the configuration shows a minimum version newer than the
installed one, the app SHALL replace its content with an "update required"
screen that explains why and offers a button to the platform's app store. On
web the app is always current and this screen SHALL NOT appear.

#### Scenario: Version below the minimum at start-up
- **WHEN** the configuration reports a minimum version newer than the installed app
- **THEN** the app shows the update-required screen and no other content

#### Scenario: Version rejected during use
- **WHEN** any API call is answered with code `update_required`
- **THEN** the app shows the update-required screen

### Requirement: Service unreachable
Surface: both. When the app cannot reach the API because there is no network,
the request times out, or the service reports a failure, the app SHALL show a
plain-language message saying so and a retry control. It SHALL NOT show a
blank screen, a raw error code or a technical message.

#### Scenario: No network at start-up
- **WHEN** a person opens the app with no network connection
- **THEN** the app shows a message that it cannot connect and a retry button

#### Scenario: Retry succeeds
- **WHEN** the person presses retry after the connection returns
- **THEN** the app loads its configuration and shows the home screen

#### Scenario: Service failure
- **WHEN** the API answers the configuration request with a server error
- **THEN** the app shows the same cannot-connect message and retry button

### Requirement: Tolerance of unknown configuration
Surface: both. The app SHALL ignore configuration fields and feature flags it
does not recognise, so that a newer server never breaks an older app.

#### Scenario: Unknown flag
- **WHEN** the configuration contains a feature flag the installed app does not know
- **THEN** the app starts normally and behaves as if the flag were absent

### Requirement: Client identification
Surface: both. Every request the app makes to the API SHALL carry its platform
and its app version.

#### Scenario: Request from the Android app
- **WHEN** the Android app calls the API
- **THEN** the request identifies the platform as `android` and states the installed version

### Requirement: Text scaling
Surface: both. The app SHALL respect the text size the person has chosen on
their device or browser. At 200 percent text size every screen SHALL remain
readable and operable, with no text cut off or overlapping and no control
pushed out of reach.

#### Scenario: Large text on mobile
- **WHEN** the device's text size is set to its largest standard setting
- **THEN** the home, update-required and cannot-connect screens show all their text and controls

#### Scenario: Browser zoom on web
- **WHEN** the browser text size is set to 200 percent
- **THEN** the same screens remain readable and operable without horizontal scrolling

### Requirement: Screen reader and keyboard access
Surface: both. Every screen SHALL be usable with the platform's screen reader:
each control has a spoken name and role, and a change of screen is announced.
On web every control SHALL also be reachable and operable by keyboard with a
visible focus indicator.

#### Scenario: Retry control announced
- **WHEN** a screen reader user reaches the retry control on the cannot-connect screen
- **THEN** it is announced as a button with a name describing the action

#### Scenario: Keyboard use on web
- **WHEN** a person navigates the web app using only the keyboard
- **THEN** every control can be reached and activated, and the focused control is visibly marked

### Requirement: Colour contrast and touch targets
Surface: both. Text SHALL meet a contrast ratio of at least 4.5 to 1 against
its background, and every interactive control SHALL offer a target of at least
48 by 48 density-independent pixels on mobile and 24 by 24 CSS pixels on web.

#### Scenario: Contrast check
- **WHEN** the automated accessibility check runs against each screen
- **THEN** it reports no contrast failures

#### Scenario: Touch target size
- **WHEN** the retry and update buttons are measured on mobile
- **THEN** each is at least 48 by 48 density-independent pixels

### Requirement: Externalised wording
Surface: both. All wording shown to people SHALL come from a message catalogue
keyed by locale, with English as the first locale, so that Indian languages
can be added without changing screens. A missing translation SHALL fall back
to English.

#### Scenario: Unsupported device language
- **WHEN** the device language has no catalogue
- **THEN** the app shows English wording

### Requirement: Member content not indexable on web
Surface: web. The member web app SHALL tell search engines not to index or
follow any of its pages, because member areas must never appear in search
results.

#### Scenario: Search engine instruction
- **WHEN** any page of the member web app is requested
- **THEN** the response instructs search engines not to index it

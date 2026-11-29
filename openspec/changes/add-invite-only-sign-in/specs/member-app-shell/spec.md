# Spec Delta

## MODIFIED Requirements

### Requirement: Start-up
Surface: both. On launch the app SHALL request its configuration from the API
and find out whether the person is signed in, then show the home screen to a
signed-in person and the sign-in screen to anyone else. The home screen SHALL
show the product name, the email address the person is signed in with, and a
way to reach their account.

#### Scenario: Successful start, signed in
- **WHEN** a signed-in person opens the app and the API is reachable
- **THEN** the app shows the home screen with their email address

#### Scenario: Successful start, signed out
- **WHEN** a person who is not signed in opens the app and the API is reachable
- **THEN** the app shows the sign-in screen, with no message about needing to sign in again

#### Scenario: Start with a slow connection
- **WHEN** the start-up requests have not completed
- **THEN** the app shows a loading state that a screen reader announces
- **AND** the requests are abandoned after a fixed timeout instead of waiting indefinitely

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
- **THEN** the app completes start-up and shows the home screen to a signed-in person and the sign-in screen to anyone else

#### Scenario: Service failure
- **WHEN** the API answers a start-up request with a server error
- **THEN** the app shows the same cannot-connect message and retry button

## ADDED Requirements

### Requirement: Usable at phone width on web
Surface: web. Every screen of the member web app SHALL work in a phone
browser: at a width of 360 CSS pixels all content fits without sideways
scrolling, every control can be reached and used, and a text field being
typed in stays visible above the on-screen keyboard.

#### Scenario: Phone-sized browser
- **WHEN** any screen is opened in a browser 360 CSS pixels wide
- **THEN** nothing is cut off, there is no sideways scrolling, and every control can be used

#### Scenario: Typing a code on a phone
- **WHEN** a person taps the code field on the code entry screen in a phone browser
- **THEN** a numeric keypad is offered and the field and the continue control remain visible

### Requirement: Forms that help people get it right
Surface: both. Every form field SHALL have a visible label, SHALL say what is
wrong beside the field in plain language when input is refused, and SHALL
announce that message to a screen reader. A person SHALL never lose what they
typed because of an error.

#### Scenario: Error beside the field
- **WHEN** a person submits a form with a field that is refused
- **THEN** a message beside that field says what to change, a screen reader announces it, and the other fields keep their contents

# Spec Delta

## MODIFIED Requirements

### Requirement: Start-up
Surface: both. On launch the app SHALL request its configuration from the API
and then show the home screen to a signed-in person and the sign-in screen to
anyone else. The home screen SHALL show the product name, the email address
the person is signed in with, and a way to reach their account.

#### Scenario: Successful start, signed in
- **WHEN** a signed-in person opens the app and the API is reachable
- **THEN** the app shows the home screen with their email address

#### Scenario: Successful start, signed out
- **WHEN** a person who is not signed in opens the app and the API is reachable
- **THEN** the app shows the sign-in screen

#### Scenario: Start with a slow connection
- **WHEN** the configuration request has not completed
- **THEN** the app shows a loading state that a screen reader announces
- **AND** the request is abandoned after a fixed timeout instead of waiting indefinitely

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

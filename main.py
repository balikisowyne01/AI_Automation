from dotenv import load_dotenv  # Imports the function needed to read variables from a .env file
from google import genai  # Imports the official Google GenAI SDK

load_dotenv()  # Loads GEMINI_API_KEY from .env into the environment
client = genai.Client()  # Creates the GenAI client (automatically picks up GEMINI_API_KEY)

response = client.models.generate_content(  # Sends a request to generate text from a Gemini model
    model="gemini-3.5-flash-lite",  # Specifies the Gemini model to use
    contents="Say hello and explain what an API is in 1 short sentence.",  # Passes the prompt to the model
)  # Closes the generate_content call

print(response.text)  # Prints the model's text reply to the console